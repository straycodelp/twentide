// packs/FORMAT.md says what the schemas accept: its example is a valid pack, and no kind, effect or field is missing.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { srdEngine } from '../src/index.ts';
import { addingProblems, parseAnyPack } from '../src/packs/index.ts';
import { DATA_FIELDS, TEXT_KINDS } from '../src/packs/v2/data.ts';
import { EFFECT_FIELDS } from '../src/packs/v2/effects.ts';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const doc = read('../../../packs/FORMAT.md');
const section = (from: string, to: string): string => doc.slice(doc.indexOf(`\n${from}\n`), doc.indexOf(`\n${to}\n`));
const kinds = section('## Kinds', '## Conditions');
const effects = section('## Effects', '## Use');
const row = (text: string, name: string): string => text.split('\n').find((line) => line.startsWith('|') && (line.split('|')[1] ?? '').includes(`\`${name}\``)) ?? '';
const names = (text: string, field: string): boolean => new RegExp(`\`${field}\\??[\`:]`).test(text);

describe('packs/FORMAT.md', () => {
  it('has an example that can be added beside the SRD', () => {
    const example = parseAnyPack(JSON.parse(/```json\n([\s\S]*?)```/.exec(doc)?.[1] ?? ''));
    const srd = parseAnyPack(JSON.parse(read('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json')));
    if (example.format !== 2) throw new Error('the example is of format 2');
    expect(addingProblems(example, [srd])).toEqual([]);
    expect(srdEngine.loadPacks([srd, example]).skipped).toEqual([]);
  });

  it('describes every kind and its fields', () => {
    const monsters = section('### Monsters', '## Conditions');
    const missing = Object.entries(DATA_FIELDS).flatMap(([kind, fields]) =>
      row(kinds, kind) === '' ? [kind] : fields.filter((f) => !names(kind === 'monster' ? monsters : row(kinds, kind), f)).map((f) => `${kind}.${f}`),
    );
    expect([...missing, ...TEXT_KINDS.filter((kind) => row(kinds, kind) === '')]).toEqual([]);
  });

  it('describes every effect and its fields', () => {
    const choices = section('### Choices', '## Use');
    const missing = Object.entries(EFFECT_FIELDS).flatMap(([type, fields]) =>
      row(effects, type) === '' ? [type] : fields.filter((f) => f !== 'type' && !names(type === 'choice' ? row(effects, type) + choices : row(effects, type), f)).map((f) => `${type}.${f}`),
    );
    expect(missing).toEqual([]);
  });
});
