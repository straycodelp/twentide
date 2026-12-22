// The process of a campaign, which hangs or dies when a file of that name appears in the campaign's folder.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import '../../src/service/worker.ts';

process.on('message', (message: { readonly t: string, readonly dir?: string }) => {
  const { dir } = message;
  if (message.t !== 'open' || dir === undefined) return;
  setInterval(() => {
    if (existsSync(join(dir, 'die'))) {
      rmSync(join(dir, 'die'));
      process.kill(process.pid, 'SIGKILL');
    }
    if (existsSync(join(dir, 'hang'))) {
      rmSync(join(dir, 'hang'));
      for (;;);
    }
  }, 20).unref();
});
