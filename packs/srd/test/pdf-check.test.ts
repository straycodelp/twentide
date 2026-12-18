// Comparing the pack with the official PDF: the pure part, on made-up lines.
import { describe, expect, it } from 'vitest';
import { comparePack, type CheckedEntry, type PdfLine } from '../src/pdf-check.ts';

const title = (text: string): PdfLine => ({ size: 15, font: 'GillSans-SemiBold', text });
const heading = (text: string): PdfLine => ({ size: 12, font: 'GillSans-SemiBold', text });
const body = (text: string): PdfLine => ({ size: 10, font: 'Cambria', text });
const footer = (text: string): PdfLine => ({ size: 11, font: 'GillSans', text });

const lines: PdfLine[] = [
  heading('Fireball'),
  body('Level 3 Evocation (Wizard)'),
  heading('Casting Time: Action'),
  body('A bright streak flashes from you to a point you choose with-'),
  footer('System Reference Document 5.2.1'),
  body('in range, and then the creature’s gear starts to burn.'),
  title('Aboleth'),
  body('AC 17'),
  body('HP 150 (20d10 + 40)'),
  title('Otherworldly Steed'),
  body('AC 10 + 1 per spell level'),
];

const spell = (name: string, desc: string): CheckedEntry => ({ id: `srd52:spell/${name}`, kind: 'spell', text: { name, desc } });
const monster = (name: string, ac: number, hp: number): CheckedEntry => ({
  id: `srd52:monster/${name}`,
  kind: 'monster',
  text: { name },
  data: { armorClass: [{ value: ac }], hitPoints: hp },
});

describe('comparePack', () => {
  it('finds a sentence split by a hyphen, a page footer and a typographic apostrophe', () => {
    const report = comparePack(
      [spell('Fireball', "A bright streak flashes from you to a point you choose within range, and then the creature's gear starts to burn.")],
      lines,
      'en',
    );
    expect(report.sentences).toEqual({ compared: 1, missing: [] });
  });

  it('matches straight quotes with typographic ones', () => {
    const quoting = [body('You can choose the “Attack that creature” order when you cast it.')];
    const report = comparePack([spell('Command', 'You can choose the "Attack that creature" order when you cast it.')], quoting, 'en');
    expect(report.sentences.missing).toEqual([]);
  });

  it('lists a sentence the PDF does not have, and leaves table rows out', () => {
    const report = comparePack(
      [spell('Fireball', 'This sentence was never printed anywhere in the document.\n| a table row that is long enough to be compared | 1 |')],
      lines,
      'en',
    );
    expect(report.sentences.compared).toBe(1);
    expect(report.sentences.missing).toEqual([{ id: 'srd52:spell/Fireball', text: 'This sentence was never printed anywhere in the document.' }]);
  });

  it('reports names, spells and stat blocks on one side only', () => {
    const report = comparePack([spell('Wish', ''), monster('Aboleth', 17, 150)], lines, 'en');
    expect(report.namesNotInPdf).toEqual(['srd52:spell/Wish']);
    expect(report.spellsNotInPack).toEqual(['Fireball']);
    expect(report.statBlocksNotInPack).toEqual(['Otherworldly Steed']);
  });

  it('compares armor class and hit points of monsters', () => {
    const report = comparePack([monster('Aboleth', 16, 150)], lines, 'en');
    expect(report.monsters).toEqual({ compared: 1, different: [{ id: 'srd52:monster/Aboleth', pack: '16/150', pdf: '17/150' }] });
  });

  it('reads the Italian labels', () => {
    const italian: PdfLine[] = [title('Aboleth'), body('CA 17'), body('PF 150 (20d10 + 40)')];
    expect(comparePack([monster('Aboleth', 17, 150)], italian, 'it').monsters).toEqual({ compared: 1, different: [] });
  });
});
