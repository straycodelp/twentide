import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Names the build in the page, from its files' names, which hold the hash of their contents. */
const buildName = (): Plugin => ({
  name: 'twentide-build-name',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, { bundle }) => {
      const content = createHash('sha256').update(Object.keys(bundle ?? {}).toSorted().join('\n')).digest('hex').slice(0, 16);
      return bundle ? [{ tag: 'meta', attrs: { name: 'build', content }, injectTo: 'head' }] : [];
    },
  },
});

const LICENCES = 'licenses.md';

/** Vite lists the packages of the scripts and the fonts; it misses the styles, the rules engine and its data. */
const otherLicences = (): Plugin => ({
  name: 'twentide-other-licences',
  apply: 'build',
  closeBundle() {
    for (const name of ['tailwindcss', 'tw-animate-css']) {
      const read = (file: string): string => readFileSync(new URL(`../../node_modules/${name}/${file}`, import.meta.url), 'utf8');
      const { version, license } = JSON.parse(read('package.json')) as { version: string; license: string };
      appendFileSync(new URL(`dist/${LICENCES}`, import.meta.url), `\n## ${name} - ${version} (${license})\n\n${read('LICENSE').trim()}\n`);
    }
    for (const [name, file] of [['srd-rules-engine', 'LICENSE'], ['5e-database', 'licenses/5e-database.txt'], ['open5e-api', 'licenses/open5e.txt']] as const) {
      const text = readFileSync(new URL(`../../vendor/srd-rules-engine/${file}`, import.meta.url), 'utf8');
      appendFileSync(new URL(`dist/${LICENCES}`, import.meta.url), `\n## ${name} (MIT)\n\n${text.trim()}\n`);
    }
  },
});

/** The program's version: the pages it serves are of the same release. */
const VERSION = (JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8')) as { version: string }).version;

// Relative asset paths: the same build is served over HTTP to phones and loaded from disk by the PC program.
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  plugins: [react(), tailwindcss(), buildName(), otherLicences()],
  // A font is a file of its own: the page's policy allows no data: URL for one.
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4000, assetsInlineLimit: 0, license: { fileName: LICENCES } },
});
