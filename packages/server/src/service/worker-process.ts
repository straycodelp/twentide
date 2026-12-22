// The process of a campaign, seen from the service: started, watched, stopped.
import { fork, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import type { FromWorker, OpenCampaign, ToWorker } from './messages.ts';

export interface WorkerLimits {
  /** Memory for the objects of one campaign, in MB: past it that process ends, alone. */
  readonly memoryMb: number
  /** How long a campaign may take to open. */
  readonly openMs: number
  /** How often a process is asked whether it answers. */
  readonly pingMs: number
  /** How long it may go without answering before it is killed. */
  readonly hangMs: number
  /** How long it may take to stop before it is killed. */
  readonly stopMs: number
}

/** The system's variables a process needs to run; none of the service's, which may hold secrets. */
const KEPT_ENV = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'TZ', 'LANG'];
const childEnv = (): NodeJS.ProcessEnv => Object.fromEntries(KEPT_ENV.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));

export class WorkerProcess {
  readonly socket: string;
  readonly pid: number | undefined;
  /** The process takes connections. Rejects when it ends first. */
  readonly ready: Promise<void>;
  /** The process is gone; `true` when it had been asked to stop. */
  readonly gone: Promise<boolean>;
  readonly #child: ChildProcess;
  readonly #limits: WorkerLimits;
  #stopping = false;
  #invitation: string | null = null;
  /** Pings sent since the process was last heard. */
  #unanswered = 0;

  constructor(script: string, open: OpenCampaign, limits: WorkerLimits) {
    this.#limits = limits;
    this.socket = open.socket;
    const child = fork(script, [], {
      execArgv: [`--max-old-space-size=${limits.memoryMb}`],
      env: childEnv(),
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      serialization: 'advanced',
    });
    this.#child = child;
    this.pid = child.pid;
    this.gone = new Promise((done) => {
      const end = (): void => {
        // One that is killed leaves its socket on the disk; on Windows it is not a file.
        if (process.platform !== 'win32') rmSync(open.socket, { force: true });
        done(this.#stopping);
      };
      child.once('exit', end);
      // Not started at all: there will be no exit.
      child.once('error', () => {
        if (child.pid === undefined) end();
      });
    });
    this.ready = new Promise((done, fail) => {
      const late = setTimeout(() => {
        fail(new Error('the campaign took too long to open'));
        this.#kill();
      }, limits.openMs);
      child.on('message', (message: FromWorker) => {
        this.#unanswered = 0;
        if (message.t === 'pong') return;
        if (message.t === 'invitation') {
          this.#invitation = message.invitation;
          return;
        }
        clearTimeout(late);
        if (message.t === 'failed') return fail(new Error(message.detail));
        this.#watch();
        done();
      });
      void this.gone.then(() => {
        clearTimeout(late);
        fail(new Error('the process of the campaign ended'));
      });
    });
    // Who opens the campaign waits for it; a failure nobody waits for is not an error of the service.
    this.ready.catch(() => {});
    this.#send(open);
  }

  /** The link to the campaign; null while it is not open, and only its DM is taken. */
  get invitation(): string | null {
    return this.#invitation;
  }

  /** Resolves once the process is gone. */
  async stop(): Promise<void> {
    if (!this.#stopping) {
      this.#stopping = true;
      this.#send({ t: 'stop' });
      const late = setTimeout(() => this.#kill(), this.#limits.stopMs);
      void this.gone.then(() => clearTimeout(late));
    }
    await this.gone;
  }

  #watch(): void {
    const timer = setInterval(() => {
      // Counted, not timed: after the whole machine was suspended nobody is late.
      if (this.#unanswered * this.#limits.pingMs >= this.#limits.hangMs) return this.#kill();
      this.#unanswered++;
      this.#send({ t: 'ping' });
    }, this.#limits.pingMs);
    void this.gone.then(() => clearInterval(timer));
  }

  #send(message: ToWorker): void {
    // A process that is ending cannot be told anything: `gone` says it.
    if (this.#child.connected) this.#child.send(message, () => {});
  }

  #kill(): void {
    this.#child.kill('SIGKILL');
  }
}
