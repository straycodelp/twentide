// Bundles the process of a campaign into dist/.
import { join } from 'node:path';
import { bundle } from './bundle.ts';

const root = join(import.meta.dirname, '..');
await bundle(join(root, 'src/service/worker.ts'), join(root, 'dist/worker.mjs'));
