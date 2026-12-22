// Measures what each open campaign costs: the memory of its process and the time it takes to open.
//   npm run memory -w @twentide/server -- [campaigns] [memoryMb]
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundle } from './bundle.ts';

const MB = 1024 * 1024;
const COUNT = Number(process.argv[2] ?? 5);

/** What only this process holds, in MB: private memory on Windows, resident memory elsewhere. */
function memoryOf(pid: number): number {
  if (process.platform === 'win32') {
    return Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).PrivateMemorySize64`], { encoding: 'utf8' })) / MB;
  }
  return Number(/^VmRSS:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? Number.NaN) / 1024;
}

const root = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'twentide-memory-'));
const worker = join(dir, 'worker.mjs');
const built = join(dir, 'service.mjs');
await Promise.all([bundle(join(root, 'src/service/worker.ts'), worker), bundle(join(root, 'src/service/index.ts'), built)]);
const { parseServiceKeys, Service, SERVICE_LIMITS } = (await import(pathToFileURL(built).href)) as typeof import('../src/service/index.ts');
const service = Service.open({
  dir,
  keys: parseServiceKeys(randomBytes(32).toString('base64url')),
  packs: [join(root, '../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')],
  code: 'memory',
  mailer: async () => {},
  appDir: null,
  origin: 'http://localhost',
  worker,
  limits: { memoryMb: Number(process.argv[3] ?? SERVICE_LIMITS.memoryMb) },
});
try {
  for (let i = 0; i < COUNT; i++) {
    const from = performance.now();
    await service.create({ name: `Campaign ${i}`, dmName: 'Sam' });
    process.stdout.write(`opened in ${Math.round(performance.now() - from)} ms\n`);
  }
  for (const wait of [0, 15_000]) {
    await new Promise((done) => setTimeout(done, wait));
    const each = [...service.running.values()].map((pid) => Math.round(memoryOf(pid ?? 0)));
    process.stdout.write(`after ${wait / 1000} s: ${each.join(', ')} MB; the service: ${Math.round(memoryOf(process.pid))} MB\n`);
  }
} finally {
  await service.stop();
  rmSync(dir, { recursive: true, force: true });
}
