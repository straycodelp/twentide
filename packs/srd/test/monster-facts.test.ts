// The facts of a stat block, on made-up lines.
import { describe, expect, it } from 'vitest';
import { monsterFacts } from '../src/monster-facts.ts';
import type { PdfLine } from '../src/pdf-check.ts';

const title = (text: string): PdfLine => ({ size: 15, font: 'GillSans-SemiBold', text });
const header = (text: string): PdfLine => ({ size: 9, font: 'Optima-Bold', text });
const legendary = (text: string): PdfLine => ({ size: 9, font: 'Optima-Italic', text });

describe('monsterFacts', () => {
  const facts = monsterFacts([
    title('Aboleth'),
    header('AC 17 Initiative +7 (17)'),
    legendary('Legendary Action Uses: 3 (4 in Lair). Immediately after'),
    title('Goblin Boss'),
    header('AC 17 Initiative +2 (12)'),
    title('Zombie'),
    header('AC 8 Initiative −2 (8)'),
    title('Lich'),
    header('AC 20 Initiative +12 (22)'),
    legendary('Legendary Action Uses: 3. Immediately after another'),
  ]);

  it('reads the initiative and the legendary uses with their lair count', () => {
    expect(facts.get('aboleth')).toEqual({ initiative: { bonus: 7, score: 17 }, legendaryUses: { uses: 3, inLair: 4 } });
  });
  it('leaves out what the block does not state', () => {
    expect(facts.get('goblin boss')).toEqual({ initiative: { bonus: 2, score: 12 } });
    expect(facts.get('lich')?.legendaryUses).toEqual({ uses: 3 });
  });
  it('reads a typographic minus', () => {
    expect(facts.get('zombie')?.initiative).toEqual({ bonus: -2, score: 8 });
  });
});
