import type { Character, DerivedSheet } from '@twentide/core';
import type { Content } from '../content.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { useContent } from './content-context.ts';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function classLine(content: Content, classes: readonly { readonly class: string, readonly levels: number }[], locale: 'en' | 'it'): string {
  return classes.map((c) => `${content.nameOf(c.class, locale)} ${c.levels}`).join(' / ');
}

/** A whole character: what its player and the DM see. */
export function Sheet({ character, sheet }: { readonly character: Character, readonly sheet: DerivedSheet | null }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf } = content;
  const max = sheet ? sheet.hitPoints.max + character.hp.bonusMax : null;
  return (
    <div className="sheet">
      <h3>{character.name}</h3>
      <p className="muted">
        {nameOf(character.species, locale)} · {classLine(content, character.classes, locale)}
        {character.background ? ` · ${nameOf(character.background, locale)}` : ''}
      </p>
      {sheet && max !== null && (
        <div className="stats">
          <Stat label={t('sheet.hp')} value={`${Math.max(0, max - character.hp.damage)} / ${max}`} />
          <Stat label={t('sheet.ac')} value={sheet.armorClass} />
          <Stat label={t('sheet.proficiency')} value={signed(sheet.proficiencyBonus)} />
          {character.hp.temp > 0 && <Stat label={t('sheet.temp')} value={character.hp.temp} />}
        </div>
      )}
      <div className="stats abilities">
        {ABILITIES.map((a) => (
          <Stat key={a} label={t(`ability.${a}` as MessageKey)} value={character.abilities[a]} detail={signed(Math.floor((character.abilities[a] - 10) / 2))} />
        ))}
      </div>
      <p className="muted small">{t('sheet.baseAbilities')}</p>
      {sheet?.spellcasting.map((c) => (
        <div className="stats" key={c.class}>
          <Stat label={nameOf(c.class, locale)} value={`${t('sheet.saveDc')} ${c.saveDc}`} detail={`${t('sheet.spellAttack')} ${signed(c.attackBonus)}`} />
        </div>
      ))}
      {sheet && sheet.spellSlots.some((n) => n > 0) && (
        <>
          <h4>{t('sheet.slots')}</h4>
          <div className="stats">
            {sheet.spellSlots.flatMap((count, i) => {
              if (count === 0) return [];
              const level = String(i + 1);
              return [<Stat key={level} label={t('sheet.slotLevel', { level })} value={`${count - (character.slots.used[level] ?? 0)} / ${count}`} />];
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function Stat({ label, value, detail }: { readonly label: string, readonly value: string | number, readonly detail?: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {detail && <span className="stat-detail">{detail}</span>}
    </div>
  );
}
