// Bundles the service and the process of a campaign into dist/.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundle } from './bundle.ts';

const root = join(import.meta.dirname, '..');
/** The program's version: the service is of the same release. */
const { version } = JSON.parse(readFileSync(join(root, '../desktop/package.json'), 'utf8')) as { version: string };

await Promise.all([
  bundle(join(root, 'src/service/worker.ts'), join(root, 'dist/worker.mjs')),
  bundle(join(root, 'src/service/main.ts'), join(root, 'dist/service.mjs'), { PROGRAM_VERSION: JSON.stringify(version) }),
]);
