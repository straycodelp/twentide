// Bundles the service and the process of a campaign into dist/.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { licencesOf, packageFolders } from '../../desktop/scripts/licences.ts';
import { bundle } from './bundle.ts';

const root = join(import.meta.dirname, '..');
/** The program's version: the service is of the same release. */
const { version } = JSON.parse(readFileSync(join(root, '../desktop/package.json'), 'utf8')) as { version: string };

const inputs = await Promise.all([
  bundle(join(root, 'src/service/worker.ts'), join(root, 'dist/worker.mjs')),
  bundle(join(root, 'src/service/main.ts'), join(root, 'dist/service.mjs'), { PROGRAM_VERSION: JSON.stringify(version) }),
]);
writeFileSync(join(root, 'dist/licenses.md'), licencesOf(packageFolders(inputs.flat())));
