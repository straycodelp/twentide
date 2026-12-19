// The licences of the npm packages bundled in the program: their notices must travel with the copies.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//;

/** The folders of the npm packages among the files of a bundle, each once. */
export function packageFolders(inputs: readonly string[]): string[] {
  const folders = inputs.map((path) => PACKAGE.exec(path.replaceAll('\\', '/'))?.[1]).filter((folder) => folder !== undefined);
  return [...new Set(folders)].toSorted();
}

/** Name, version and licence text of a package. Stops on one without a text: somebody has to look at it. */
export function licenceOf(folder: string): string {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Record<string, string>;
  const file = readdirSync(folder).find((entry) => /^(licen[cs]e|copying)/i.test(entry));
  if (!file) throw new Error(`${name} has no licence file`);
  return `## ${name} - ${version} (${license})\n\n${readFileSync(join(folder, file), 'utf8').trim()}\n`;
}

export const licencesOf = (folders: readonly string[]): string => `# Licenses\n\n${folders.map(licenceOf).join('\n')}`;
