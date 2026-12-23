// A file from outside is checked in a process of its own, which ends when it takes too long or too much memory: the
// table of the campaign goes on. What passes here is then opened by the campaign's process, whose limits are wider.
import { fork } from 'node:child_process';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { BackupError, inspectBackup, prepareRestore, type BackupInfo } from '../backup.ts';
import { openDm } from '../dm.ts';
import { Host } from '../host.ts';
import { systemClock, systemRandom } from '../node-ports.ts';
import { AddPackError, checkPackFile, readPackFiles, type CheckedPack, type PackFile, type PackProblem } from '../packs.ts';
import { SqliteStorage } from '../storage.ts';
import { childEnv } from './child-env.ts';
import { serviceSealer, type ServiceKey } from './keys.ts';

export interface CheckLimits {
  /** Memory for the objects of the check, in MB. */
  readonly checkMemoryMb: number
  /** How long a check may take. */
  readonly checkMs: number
}

export type FileToCheck =
  | { readonly kind: 'pack', readonly path: string, readonly loaded: readonly PackFile[], readonly builtIn: ReadonlySet<string> }
  /** `packs`: the files of those the program brings. The folder of `path` is the check's to write in. */
  | { readonly kind: 'backup', readonly path: string, readonly keys: readonly ServiceKey[], readonly packs: readonly string[], readonly code: string };

/** The only message to the process of a check. */
export interface CheckFile {
  readonly t: 'check'
  readonly file: FileToCheck
  readonly ms: number
}

type Checked =
  | { readonly t: 'checked', readonly value: unknown }
  | { readonly t: 'pack', readonly problem: PackProblem, readonly detail: string }
  | { readonly t: 'backup', readonly message: string }
  | { readonly t: 'failed', readonly message: string };

/** The process of the check ended without an answer: the file asks for more than it may. */
export class TooHeavy extends Error {
  override readonly name = 'TooHeavy';
}

export const checkPackApart = (file: Omit<FileToCheck & { readonly kind: 'pack' }, 'kind'>, limits: CheckLimits, signal: AbortSignal): Promise<CheckedPack> =>
  checkApart({ kind: 'pack', ...file }, limits, signal) as Promise<CheckedPack>;

export const checkBackupApart = (file: Omit<FileToCheck & { readonly kind: 'backup' }, 'kind'>, limits: CheckLimits, signal: AbortSignal, program?: string): Promise<BackupInfo> =>
  checkApart({ kind: 'backup', ...file }, limits, signal, program) as Promise<BackupInfo>;

/** Runs `program`, by default this same one, as the process of a check. `signal` kills it. */
function checkApart(file: FileToCheck, { checkMemoryMb, checkMs }: CheckLimits, signal: AbortSignal, program = process.argv[1] ?? ''): Promise<unknown> {
  return new Promise((done, fail) => {
    const child = fork(program, [], {
      execArgv: [`--max-old-space-size=${checkMemoryMb}`],
      env: childEnv(),
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      serialization: 'advanced',
      signal,
      killSignal: 'SIGKILL',
    });
    child.once('error', fail);
    child.once('message', (answer: Checked) => {
      if (answer.t === 'checked') done(answer.value);
      else if (answer.t === 'pack') fail(new AddPackError(answer.problem, answer.detail));
      else if (answer.t === 'backup') fail(new BackupError(answer.message));
      else fail(new Error(answer.message));
    });
    child.once('exit', (code, killed) => fail(new TooHeavy(`the check of a file ended before its answer: ${killed ?? code}`)));
    child.send({ t: 'check', file, ms: checkMs } satisfies CheckFile, () => {});
  });
}

/** Ends this process after `ms`, from another thread: this one may be busy, and whoever started it gone. */
function endAfter(ms: number): void {
  new Worker("setTimeout(() => process.kill(process.pid, 'SIGKILL'), require('node:worker_threads').workerData)", { eval: true, workerData: ms });
}

/** Opens the campaign of the backup in a copy, as a restore will: one that does not open must not replace one that does. */
async function tryBackup({ path, keys, packs, code }: FileToCheck & { readonly kind: 'backup' }): Promise<BackupInfo> {
  const sealer = serviceSealer(keys);
  const info = await inspectBackup(path, sealer);
  const trial = join(dirname(path), 'trial.db');
  (await prepareRestore(path, trial, info.keysOpen ? null : { random: systemRandom, now: new Date(), sealer }))();
  const ports = { storage: new SqliteStorage(trial), clock: systemClock, random: systemRandom };
  try {
    const host = await Host.open({ ...ports, packs: readPackFiles(packs), sealer, code });
    const dm = await openDm(host, ports);
    await dm.close();
    await host.stop();
  } catch (error) {
    throw new BackupError(`the campaign in this file does not open: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  } finally {
    ports.storage.close();
  }
  return info;
}

async function answerOf(file: FileToCheck): Promise<Checked> {
  try {
    return { t: 'checked', value: await (file.kind === 'pack' ? checkPackFile(file.path, file.loaded, file.builtIn) : tryBackup(file)) };
  } catch (error) {
    if (error instanceof AddPackError) return { t: 'pack', problem: error.problem, detail: error.detail };
    const message = error instanceof Error ? error.message : String(error);
    return { t: error instanceof BackupError ? 'backup' : 'failed', message };
  }
}

/** Runs this process as that of a check. */
export async function runCheck({ file, ms }: CheckFile): Promise<void> {
  endAfter(ms);
  const answer = await answerOf(file);
  process.send?.(answer, undefined, undefined, () => process.exit(0));
}
