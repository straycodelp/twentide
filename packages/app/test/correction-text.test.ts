import { describe, expect, it } from 'vitest';
import { correctionText } from '../src/shared/correction-text.ts';
import { translate } from '../src/i18n/index.ts';

const say = (args: Record<string, unknown>): string => correctionText(translate('en'), (id) => `[${id}]`, args, 'en').join(' · ');

describe('what a correction asks for', () => {
  it('names the subclass chosen, or that it is taken away', () => {
    expect(say({ field: 'subclass', subclass: 'demo:subclass/evoker' })).toBe('Subclass · [demo:subclass/evoker]');
    expect(say({ field: 'subclass', subclass: null })).toBe('Subclass · None');
  });

  it('names the resource whose uses change', () => {
    expect(say({ field: 'resourceUsed', resource: 'demo:resource/rage', from: 0, to: 2 })).toBe('Uses spent: [demo:resource/rage] · from 0 to 2');
  });

  it('tells death save successes from failures', () => {
    expect(say({ field: 'deathSaves', which: 'successes', from: 0, to: 1 })).toBe('Death saves: successes · from 0 to 1');
    expect(say({ field: 'deathSaves', which: 'failures', from: 1, to: 0 })).toBe('Death saves: failures · from 1 to 0');
  });

  it('names the experience corrected', () => {
    expect(say({ field: 'experience', from: 300, to: 450 })).toBe('Experience points · from 300 to 450');
  });

  it('says a forced value, its removal and the note', () => {
    expect(say({ key: 'ac', value: 19, note: 'shield' })).toBe('Armor class · to 19 · Why: shield');
    expect(say({ key: 'ac', value: null })).toBe('Armor class · back to the computed value');
  });
});
