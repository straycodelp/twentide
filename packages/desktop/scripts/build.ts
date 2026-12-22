// Bundles the main process into dist/: the engine is written for a bundler (extensionless imports, JSON modules).
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { licencesOf, packageFolders } from './licences.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
mkdirSync(out, { recursive: true });

const { metafile } = await build({
  absWorkingDir: root,
  metafile: true,
  entryPoints: [join(root, 'src/main.ts')],
  outfile: join(out, 'main.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'warning',
  // Bundled CommonJS dependencies (ws) call require; give them one.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
});
writeFileSync(join(out, 'licenses.md'), licencesOf(packageFolders(Object.keys(metafile.inputs)).map((folder) => join(root, folder))));
copyFileSync(join(root, 'src/preload.cjs'), join(out, 'preload.cjs'));
for (const icon of ['icon.ico', 'icon.png']) copyFileSync(join(root, 'assets', icon), join(out, icon));
