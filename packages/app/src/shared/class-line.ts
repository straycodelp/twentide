// The classes of a character in one line.
import type { Content } from '../content.ts';

export function classLine(content: Content, classes: readonly { readonly class: string, readonly levels: number, readonly subclass?: string | null }[], locale: 'en' | 'it'): string {
  const one = (c: (typeof classes)[number]): string => {
    const subclass = c.subclass ? ` (${content.nameOf(c.subclass, locale)})` : '';
    return `${content.nameOf(c.class, locale)} ${c.levels}${subclass}`;
  };
  return classes.map(one).join(' / ');
}
