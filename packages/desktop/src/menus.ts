// The keys of the program's window, which has no menu bar, and the menu of a right click on text.
import type { ContextMenuParams, Input, MenuItemConstructorOptions } from 'electron';
import type { MessageKey } from '../../app/src/i18n/en.ts';

export type WindowAction = 'zoomIn' | 'zoomOut' | 'resetZoom' | 'fullScreen' | 'reload' | 'developerTools';

/** By the character typed, not by the key's place, which changes with the keyboard; "=" is "+" without Shift on some. */
const ZOOM: ReadonlyMap<string, WindowAction> = new Map([['+', 'zoomIn'], ['=', 'zoomIn'], ['-', 'zoomOut'], ['0', 'resetZoom']]);

/**
 * What a key does to the window, or null when it is the page's. Reloading loses what is being written, so it is left to
 * whoever runs the program from the repository.
 */
export function windowAction(
  { type, key, control, shift, alt, meta }: Pick<Input, 'type' | 'key' | 'control' | 'shift' | 'alt' | 'meta'>,
  developing: boolean,
): WindowAction | null {
  if (type !== 'keyDown' || alt || meta) return null;
  if (!control) return key === 'F11' && !shift ? 'fullScreen' : null;
  const letter = key.toLowerCase();
  if (developing && letter === 'r' && !shift) return 'reload';
  if (developing && letter === 'i' && shift) return 'developerTools';
  return ZOOM.get(key) ?? null;
}

/** What a right click offers: the editing commands in a field, "Copy" on selected text, nothing elsewhere. */
export function textMenu(
  { isEditable, selectionText, editFlags }: Pick<ContextMenuParams, 'isEditable' | 'selectionText' | 'editFlags'>,
  text: (key: MessageKey) => string,
): MenuItemConstructorOptions[] {
  const copy: MenuItemConstructorOptions = { role: 'copy', label: text('program.copy'), enabled: editFlags.canCopy };
  if (!isEditable) return selectionText.trim() === '' ? [] : [copy];
  return [
    { role: 'cut', label: text('program.cut'), enabled: editFlags.canCut },
    copy,
    { role: 'paste', label: text('program.paste'), enabled: editFlags.canPaste },
    { type: 'separator' },
    { role: 'selectAll', label: text('program.selectAll'), enabled: editFlags.canSelectAll },
  ];
}
