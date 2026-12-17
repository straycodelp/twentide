import { createHash } from 'node:crypto';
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

// Relative asset paths: the same build is served over HTTP to phones and loaded from disk by the PC program.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), buildName()],
  // A font is a file of its own: the page's policy allows no data: URL for one.
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 },
});
