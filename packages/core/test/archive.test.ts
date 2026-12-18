// A character put away in the archive and brought back: only the DM, never during a fight, and undoable.
import { describe, expect, it } from 'vitest';
import { commandKey, type Command } from '../src/index.ts';
import { alice, HERO, withHero } from './session.ts';

describe('archiving a character', () => {
  it('puts it away and brings it back, and the log can take either back', () => {
    const s = withHero();
    expect(s.state.characters[HERO]?.archived).toBeUndefined();
    const put = s.dm('archiveCharacter', { character: HERO });
    expect(put.status).toBe('accepted');
    expect(s.state.characters[HERO]?.archived).toBe(true);
    expect(s.dm('archiveCharacter', { character: HERO }).reasons).toEqual([{ code: 'alreadyArchived' }]);
    expect(s.dm('restoreCharacter', { character: HERO }).status).toBe('accepted');
    expect(s.state.characters[HERO]?.archived).toBeUndefined();
    expect(s.dm('restoreCharacter', { character: HERO }).reasons).toEqual([{ code: 'notArchived' }]);
    const again = s.dm('archiveCharacter', { character: HERO });
    expect(s.dm('undo', { command: commandKey(again.command as Command) }).status).toBe('accepted');
    expect(s.state.characters[HERO]?.archived).toBeUndefined();
  });

  it('is not a player\'s to do, and an unknown character is refused', () => {
    const s = withHero();
    expect(s.send(alice, 'archiveCharacter', { character: HERO }).status).not.toBe('accepted');
    expect(s.state.characters[HERO]?.archived).toBeUndefined();
    expect(s.dm('archiveCharacter', { character: 'chr_nobody01' }).reasons).toEqual([{ code: 'noCharacter' }]);
  });

  it('refuses while the character is in a fight', () => {
    const s = withHero();
    s.dm('startCombat', { combat: 'cmb_fight001', combatants: [{ kind: 'character', id: 'cbt_vex00001', character: HERO }] });
    expect(s.dm('archiveCharacter', { character: HERO }).reasons).toEqual([{ code: 'inCombat' }]);
  });
});
