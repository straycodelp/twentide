// Stops an install without the rules engine: npm would not say that the submodule is missing, or could look for a
// package of the same name in the registry.
import { existsSync } from 'node:fs';

if (!existsSync(new URL('../vendor/srd-rules-engine/package.json', import.meta.url))) {
  process.stderr.write('The rules engine is missing. Run: git submodule update --init\n');
  process.exit(1);
}
