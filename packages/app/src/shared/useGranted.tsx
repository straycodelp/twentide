// The granted entries: marked on the sheet with their note, and taken back from there.
import type { ReactNode } from 'react';
import type { Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Badge, Btn } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';
import { useRepairMode } from './repair-context.ts';

/** The `action` and `mark` of the sheet's entries; without `send` no grant is taken back. */
export function useGranted({ character, send, use }: {
  readonly character: Character
  readonly send: Send | undefined
  readonly use: ((id: string) => ReactNode) | undefined
}): { readonly action: (id: string) => ReactNode, readonly mark: (id: string) => ReactNode } {
  const { t, locale } = useI18n();
  const { nameOf, rules } = useContent();
  const asking = useRepairMode() === 'ask';
  // A grant may be saved under an id retired since.
  const grants = new Map(Object.entries(character.granted).map(([id, grant]) => [rules.resolve(id) ?? id, grant]));
  return {
    action: (id) => {
      const button = use?.(id);
      const back = send && grants.has(id) && (
        <Btn size="sm" variant="outline" aria-label={t(asking ? 'grant.askBackOf' : 'grant.backOf', { name: nameOf(id, locale) })} onClick={() => send('revokeEntry', { character: character.id, entry: id })}>
          {t(asking ? 'grant.askBack' : 'grant.back')}
        </Btn>
      );
      return button || back ? (
        <span className="flex items-center gap-2">
          {button}
          {back}
        </span>
      ) : null;
    },
    mark: (id) => {
      const grant = grants.get(id);
      return grant && <Badge tone="accent">{grant.note === undefined ? t('grant.mark') : t('grant.markNote', { note: grant.note })}</Badge>;
    },
  };
}
