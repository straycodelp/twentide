import type { ReactNode } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import type { Content } from '../content.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { useContent } from './content-context.ts';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function classLine(content: Content, classes: readonly { readonly class: string, readonly levels: number }[], locale: 'en' | 'it'): string {
  return classes.map((c) => `${content.nameOf(c.class, locale)} ${c.levels}`).join(' / ');
}

/** A whole character: what its player and the DM see. `children` come right after what changes in play. */
export function Sheet({ character, sheet, children }: { readonly character: Character, readonly sheet: DerivedSheet | null, readonly children?: ReactNode }) {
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
      <State character={character} down={max !== null && character.hp.damage >= max} />
      {children}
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
    </div>
  );
}

/** What weighs on the character now: dying, exhaustion, conditions. */
function State({ character, down }: { readonly character: Character, readonly down: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { successes, failures } = character.deathSaves;
  const conditions = Object.keys(character.conditions);
  if (!down && failures < 3 && character.exhaustion === 0 && conditions.length === 0) return null;
  return (
    <div className="row">
      {failures >= 3 ? <span className="badge rejected">{t('play.dead')}</span> : null}
      {down && failures < 3 && (
        <span className="badge rejected">{t('play.down', { successes: String(successes), failures: String(failures) })}</span>
      )}
      {character.exhaustion > 0 && <span className="badge pending">{t('play.exhaustion', { level: String(character.exhaustion) })}</span>}
      {conditions.map((id) => (
        <span className="badge pending" key={id}>
          {nameOf(id, locale)}
        </span>
      ))}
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
