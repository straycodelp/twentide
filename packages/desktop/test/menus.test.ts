// The keys kept without a menu bar, and what a right click offers.
import type { ContextMenuParams, Input } from 'electron';
import { describe, expect, it } from 'vitest';
import { textMenu, windowAction } from '../src/menus.ts';

const roles = (items: readonly { role?: string }[]): (string | undefined)[] => items.map((item) => item.role).filter(Boolean);
const click = (over: Partial<ContextMenuParams>, flags: Partial<ContextMenuParams['editFlags']> = {}) =>
  textMenu({ isEditable: false, selectionText: '', editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: true, ...flags } as ContextMenuParams['editFlags'], ...over }, (key) => key);

const key = (name: string, over: Partial<Input> = {}, developing = false) =>
  windowAction({ type: 'keyDown', key: name, control: true, shift: false, alt: false, meta: false, ...over }, developing);

describe('window keys', () => {
  it('zooms by the character typed, with or without Shift', () => {
    expect([key('+'), key('+', { shift: true }), key('='), key('-'), key('0')]).toEqual(['zoomIn', 'zoomIn', 'zoomIn', 'zoomOut', 'resetZoom']);
    expect(key('F11', { control: false })).toBe('fullScreen');
  });

  it('leaves to the page what is typed, AltGr included, and the keys it uses', () => {
    expect([key('+', { control: false }), key('+', { alt: true }), key('k'), key('c'), key('+', { type: 'keyUp' })]).toEqual([null, null, null, null, null]);
  });

  it('reloads and opens the developer tools only from the repository', () => {
    expect([key('r', {}, true), key('I', { shift: true }, true)]).toEqual(['reload', 'developerTools']);
    expect([key('r'), key('I', { shift: true })]).toEqual([null, null]);
  });
});

describe('right click', () => {
  it('offers the editing commands in a field, each only when it can act', () => {
    const items = click({ isEditable: true }, { canPaste: true });
    expect(roles(items)).toEqual(['cut', 'copy', 'paste', 'selectAll']);
    expect(items.filter((item) => item.enabled).map((item) => item.label)).toEqual(['program.paste', 'program.selectAll']);
  });

  it('offers "Copy" on selected text and nothing elsewhere', () => {
    expect(roles(click({ selectionText: 'Vex' }, { canCopy: true }))).toEqual(['copy']);
    expect(click({})).toEqual([]);
  });
});
