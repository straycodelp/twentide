// Bundles a program of this package into one file: the engine is written for a bundler (extensionless imports, JSON
// modules).
import { build } from 'esbuild';

/** Returns the files that went in, from the current folder. */
export async function bundle(entry: string, outfile: string, define: Readonly<Record<string, string>> = {}): Promise<string[]> {
  const { metafile } = await build({
    metafile: true,
    entryPoints: [entry],
    outfile,
    define,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    logLevel: 'warning',
    // Bundled CommonJS dependencies (ws) call require; give them one.
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });
  return Object.keys(metafile.inputs);
}
