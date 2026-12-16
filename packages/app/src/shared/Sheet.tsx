// The whole character as a paper sheet holds it: what its player and the DM see.
import type { ReactNode } from 'react';
import type { AttackSheet, Character, DamageSheet, DerivedSheet } from '@twentide/core';
import type { Content } from '../content.ts';
import { useI18n, type MessageKey, type Translate } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import { Inventory } from './Inventory.tsx';
import { slugText } from './outcome.ts';
import type { Send } from './Play.tsx';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

export const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function classLine(content: Content, classes: readonly { readonly class: string, readonly levels: number }[], locale: 'en' | 'it'): string {
  return classes.map((c) => `${content.nameOf(c.class, locale)} ${c.levels}`).join(' / ');
}

interface SheetProps {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  /** Given, the inventory can be changed from the sheet. */
  readonly send?: Send
  readonly disabled?: boolean
  /** Comes right after what changes in play. */
  readonly children?: ReactNode
}

export function Sheet({ character, sheet, send, disabled, children }: SheetProps) {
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
          {character.hp.temp > 0 && <Stat label={t('sheet.temp')} value={character.hp.temp} />}
          <Stat label={t('sheet.ac')} value={sheet.armorClass} />
          <Stat label={t('sheet.initiative')} value={signed(sheet.initiative)} />
          {sheet.speed !== null && <Stat label={t('sheet.speed')} value={t('sheet.feet', { n: sheet.speed })} />}
          <Stat label={t('sheet.proficiency')} value={signed(sheet.proficiencyBonus)} />
          <Stat label={t('sheet.passivePerception')} value={sheet.passivePerception} />
        </div>
      )}
      <State character={character} down={max !== null && character.hp.damage >= max} />
      {children}
      {sheet && <Warnings sheet={sheet} />}
      {sheet ? <Derived sheet={sheet} /> : <BaseAbilities character={character} />}
      <Part title={t('sheet.inventory')}>
        <Inventory character={character} attunement={sheet?.attunement ?? null} send={send} disabled={disabled} />
      </Part>
    </div>
  );
}

function Part({ title, children }: { readonly title: string, readonly children: ReactNode }) {
  return (
    <section className="sheet-part">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

/** Without a derived sheet only the stored scores are known. */
function BaseAbilities({ character }: { readonly character: Character }) {
  const { t } = useI18n();
  return (
    <div className="stats abilities">
      {ABILITIES.map((a) => (
        <Stat key={a} label={t(`ability.${a}` as MessageKey)} value={character.abilities[a]} detail={signed(Math.floor((character.abilities[a] - 10) / 2))} />
      ))}
    </div>
  );
}

function Derived({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  return (
    <>
      <div className="stats abilities">
        {ABILITIES.map((a) => (
          <Stat key={a} label={t(`ability.${a}` as MessageKey)} value={sheet.abilities[a].score} detail={signed(sheet.abilities[a].modifier)} />
        ))}
      </div>
      <Part title={t('sheet.saves')}>
        <ul className="checks">
          {ABILITIES.map((a) => (
            <Check key={a} name={t(`ability.${a}` as MessageKey)} bonus={sheet.saves[a].bonus} proficient={sheet.saves[a].proficient} />
          ))}
        </ul>
      </Part>
      <Part title={t('sheet.skills')}>
        <ul className="checks">
          {sheet.skills.map((s) => (
            <Check key={s.id} name={`${nameOf(s.id, locale)} (${t(`ability.${s.ability}` as MessageKey)})`} bonus={s.bonus} proficient={s.proficient} />
          ))}
        </ul>
      </Part>
      <Part title={t('sheet.attacks')}>
        {sheet.attacksPerAction > 1 && <p className="muted small">{t('sheet.attacksPerAction', { n: sheet.attacksPerAction })}</p>}
        <ul className="list">
          {sheet.attacks.map((a, i) => (
            <Attack key={`${a.source ?? 'unarmed'}-${i}`} attack={a} />
          ))}
        </ul>
      </Part>
      {sheet.spellcasting.length > 0 && (
        <Part title={t('sheet.spellcasting')}>
          <div className="stats">
            {sheet.spellcasting.map((c) => (
              <Stat key={c.class} label={nameOf(c.class, locale)} value={`${t('sheet.saveDc')} ${c.saveDc}`} detail={`${t('sheet.spellAttack')} ${signed(c.attackBonus)}`} />
            ))}
          </div>
        </Part>
      )}
      <Defenses sheet={sheet} />
      <SensesAndSpeeds sheet={sheet} />
      <Proficiencies sheet={sheet} />
      <Entries title={t('sheet.features')} ids={sheet.features} />
      <Entries title={t('sheet.traits')} ids={sheet.traits} />
      <Entries title={t('sheet.feats')} ids={sheet.feats} />
    </>
  );
}

function Check({ name, bonus, proficient }: { readonly name: string, readonly bonus: number, readonly proficient: boolean }) {
  const { t } = useI18n();
  return (
    <li>
      <span className={proficient ? 'dot on' : 'dot'} role="img" aria-label={proficient ? t('sheet.proficient') : undefined} />
      <span className="check-name">{name}</span>
      <span className="check-bonus">{signed(bonus)}</span>
    </li>
  );
}

const damageText = (t: Translate, d: DamageSheet): string =>
  `${d.dice}${d.bonus === 0 ? '' : d.bonus > 0 ? `+${d.bonus}` : d.bonus} ${slugText(t, 'damage', d.type)}`;

function Attack({ attack: a }: { readonly attack: AttackSheet }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const name = a.source === null ? t('sheet.unarmed') : nameOf(a.source, locale);
  const range = a.range.long === null ? t('sheet.feet', { n: a.range.normal }) : `${a.range.normal}/${t('sheet.feet', { n: a.range.long })}`;
  const details = [
    a.ranged ? t('sheet.range', { range }) : t('sheet.reach', { range }),
    a.twoHandedDamage && t('sheet.twoHanded', { damage: damageText(t, a.twoHandedDamage) }),
    a.offHand && t('sheet.offHand'),
    !a.proficient && t('sheet.notProficient'),
    ...a.properties.map((p) => nameOf(p, locale)),
    a.mastery && t('sheet.mastery', { name: nameOf(a.mastery, locale) }),
  ].filter(Boolean);
  return (
    <li className="attack">
      <strong>{name}</strong>
      <span>{t('sheet.toHit', { bonus: signed(a.attackBonus) })}</span>
      {a.damage && <span>{damageText(t, a.damage)}</span>}
      <span className="muted small">{details.join(' · ')}</span>
    </li>
  );
}

function Defenses({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const lines = (['resistance', 'immunity', 'vulnerability'] as const)
    .filter((kind) => sheet.defenses[kind].length > 0)
    .map((kind) => [t(`sheet.${kind}`), sheet.defenses[kind].map((d) => slugText(t, 'damage', d)).join(', ')] as const);
  if (sheet.conditionImmunities.length > 0) lines.push([t('sheet.conditionImmunities'), sheet.conditionImmunities.map((c) => nameOf(c, locale)).join(', ')]);
  if (lines.length === 0) return null;
  return (
    <Part title={t('sheet.defenses')}>
      <Lines lines={lines} />
    </Part>
  );
}

function SensesAndSpeeds({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t } = useI18n();
  const feet = (n: number): string => t('sheet.feet', { n });
  const lines: (readonly [string, string])[] = [
    ...Object.entries(sheet.movement).map(([mode, n]) => [slugText(t, 'move', mode), feet(n)] as const),
    ...Object.entries(sheet.senses).map(([sense, n]) => [slugText(t, 'sense', sense), feet(n)] as const),
  ];
  if (sheet.size !== null) lines.push([t('sheet.size'), slugText(t, 'size', sheet.size)]);
  if (lines.length === 0) return null;
  return (
    <Part title={t('sheet.sensesAndSpeeds')}>
      <Lines lines={lines} />
    </Part>
  );
}

function Proficiencies({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const kinds = [
    ['armor', 'sheet.armor'],
    ['weapon', 'sheet.weapons'],
    ['tool', 'sheet.tools'],
    ['language', 'sheet.languages'],
  ] as const;
  const lines = kinds
    .filter(([kind]) => sheet.proficiencies[kind].length > 0)
    .map(([kind, label]) => [t(label), sheet.proficiencies[kind].map((id) => nameOf(id, locale)).join(', ')] as const);
  if (lines.length === 0) return null;
  return (
    <Part title={t('sheet.proficiencies')}>
      <Lines lines={lines} />
    </Part>
  );
}

function Lines({ lines }: { readonly lines: readonly (readonly [string, string])[] }) {
  return (
    <dl className="lines">
      {lines.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Entries by name; each opens on its text. */
function Entries({ title, ids }: { readonly title: string, readonly ids: readonly string[] }) {
  const { locale } = useI18n();
  const { nameOf, descOf } = useContent();
  if (ids.length === 0) return null;
  return (
    <Part title={title}>
      {ids.map((id) => {
        const desc = descOf(id, locale);
        return desc ? (
          <details key={id} className="entry">
            <summary>{nameOf(id, locale)}</summary>
            <p className="entry-text">{desc}</p>
          </details>
        ) : (
          <p key={id} className="entry">{nameOf(id, locale)}</p>
        );
      })}
    </Part>
  );
}

function Warnings({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  if (sheet.warnings.length === 0) return null;
  return (
    <Part title={t('sheet.warnings')}>
      <ul className="list warnings">
        {sheet.warnings.map((w, i) => {
          const params = { ...w.params, ...(typeof w.params['item'] === 'string' && { item: nameOf(w.params['item'], locale) }) };
          return <li key={`${w.code}-${i}`}>{slugText(t, 'warn', w.code) === w.code ? t('warn.other', { code: w.code }) : t(`warn.${w.code}` as MessageKey, params)}</li>;
        })}
      </ul>
    </Part>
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
