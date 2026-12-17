// What the tabs of a sheet are made of.
import type { ReactNode } from 'react';
import type { AttackSheet, Character, DamageSheet, DerivedSheet, SpellcastingSheet } from '@twentide/core';
import { useI18n, type MessageKey, type Translate } from '../i18n/index.ts';
import { Badge, Warning } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { ABILITIES, ScoresEdit } from './EditCharacter.tsx';
import { Explain } from './Explain.tsx';
import { slugText } from './outcome.ts';
import type { Send } from './Play.tsx';

export const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function Stat({ label, value, detail }: { readonly label: string, readonly value: string | number, readonly detail?: string }) {
  return (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {detail && <span className="stat-detail">{detail}</span>}
    </>
  );
}

/** A tile that is not a button. */
export function Tile(props: { readonly label: string, readonly value: string | number, readonly detail?: string }) {
  return (
    <div className="stat">
      <Stat {...props} />
    </div>
  );
}

export function Part({ title, children }: { readonly title: string, readonly children: ReactNode }) {
  return (
    <section className="sheet-part">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

interface Context {
  readonly character: Character
  readonly sheet: DerivedSheet
  /** Given, a number can be fixed by the DM. */
  readonly force?: Send | undefined
}

export function AbilitiesTab({ character, sheet, force, edit, send, disabled }: Context & { readonly edit: boolean, readonly send?: Send | undefined, readonly disabled?: boolean | undefined }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const name = (a: string): string => t(`ability.${a}` as MessageKey);
  return (
    <>
      <div className="stats abilities">
        {ABILITIES.map((a) => (
          <Explain key={a} character={character} sheet={sheet} title={name(a)} overrideKey={`ability.${a}`} send={force}>
            <Stat label={name(a)} value={sheet.abilities[a].score} detail={signed(sheet.abilities[a].modifier)} />
          </Explain>
        ))}
      </div>
      {edit && send && <ScoresEdit character={character} send={send} disabled={disabled} />}
      <Part title={t('sheet.saves')}>
        <ul className="checks">
          {ABILITIES.map((a) => (
            <li key={a}>
              <Explain character={character} sheet={sheet} title={`${t('sheet.saves')}: ${name(a)}`} target={{ kind: 'save', ability: a }} overrideKey={`save.${a}`} send={force} className="check">
                <Check name={name(a)} bonus={sheet.saves[a].bonus} proficient={sheet.saves[a].proficient} />
              </Explain>
            </li>
          ))}
        </ul>
      </Part>
      <Part title={t('sheet.skills')}>
        <ul className="checks">
          {sheet.skills.map((s) => (
            <li key={s.id}>
              <Explain character={character} sheet={sheet} title={nameOf(s.id, locale)} target={{ kind: 'skill', id: s.id }} overrideKey={`skill.${s.id}`} send={force} className="check">
                <Check name={`${nameOf(s.id, locale)} (${name(s.ability)})`} bonus={s.bonus} proficient={s.proficient} />
              </Explain>
            </li>
          ))}
        </ul>
      </Part>
      <Defenses sheet={sheet} />
    </>
  );
}

function Check({ name, bonus, proficient }: { readonly name: string, readonly bonus: number, readonly proficient: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <span className={proficient ? 'dot on' : 'dot'} role="img" aria-label={proficient ? t('sheet.proficient') : undefined} />
      <span className="check-name">{name}</span>
      <span className="check-bonus">{signed(bonus)}</span>
    </>
  );
}

const damageText = (t: Translate, d: DamageSheet): string => `${d.dice}${d.bonus === 0 ? '' : d.bonus > 0 ? `+${d.bonus}` : d.bonus} ${slugText(t, 'damage', d.type)}`;

export function AttacksTab({ character, sheet }: Context) {
  const { t } = useI18n();
  return (
    <>
      {sheet.attacksPerAction > 1 && <p className="muted small">{t('sheet.attacksPerAction', { n: sheet.attacksPerAction })}</p>}
      <ul className="list">
        {sheet.attacks.map((a, i) => (
          <Attack key={`${a.source ?? 'unarmed'}-${i}`} attack={a} character={character} sheet={sheet} />
        ))}
      </ul>
    </>
  );
}

function Attack({ attack: a, character, sheet }: Context & { readonly attack: AttackSheet }) {
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  const name = a.source === null ? t('sheet.unarmed') : nameOf(a.source, locale);
  const range = a.range.long === null ? distance(a.range.normal) : `${distance(a.range.normal)}/${distance(a.range.long)}`;
  const details = [
    a.ranged ? t('sheet.range', { range }) : t('sheet.reach', { range }),
    a.twoHandedDamage && t('sheet.twoHanded', { damage: damageText(t, a.twoHandedDamage) }),
    a.offHand && t('sheet.offHand'),
    !a.proficient && t('sheet.notProficient'),
    ...a.properties.map((p) => nameOf(p, locale)),
    a.mastery && t('sheet.mastery', { name: nameOf(a.mastery, locale) }),
  ].filter(Boolean);
  const toHit = <span>{t('sheet.toHit', { bonus: signed(a.attackBonus) })}</span>;
  return (
    <li className="attack">
      <strong>{name}</strong>
      {a.source === null ? (
        toHit
      ) : (
        <Explain character={character} sheet={sheet} title={name} target={{ kind: 'attack', source: a.source }} className="inline-explain">
          {toHit}
        </Explain>
      )}
      {a.damage && <span>{damageText(t, a.damage)}</span>}
      <span className="muted small">{details.join(' · ')}</span>
    </li>
  );
}

export function SpellsTab({ character, sheet, force, after }: Context & { readonly after?: ((caster: SpellcastingSheet) => ReactNode) | undefined }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  return (
    <div className="casts">
      {sheet.spellcasting.map((c) => (
        <div key={c.class} className="cast">
          <h4>{nameOf(c.class, locale)}</h4>
          <div className="stats">
            <Explain character={character} sheet={sheet} title={t('sheet.saveDc')} target={{ kind: 'spellDc' }} overrideKey="spellDc" send={force}>
              <Stat label={t('sheet.saveDc')} value={c.saveDc} />
            </Explain>
            <Explain character={character} sheet={sheet} title={t('sheet.spellAttack')} target={{ kind: 'spellAttack' }} overrideKey="spellAttack" send={force}>
              <Stat label={t('sheet.spellAttack')} value={signed(c.attackBonus)} />
            </Explain>
          </div>
          {after?.(c)}
        </div>
      ))}
    </div>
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

export function ProficienciesTab({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  const kinds = [
    ['armor', 'sheet.armor'],
    ['weapon', 'sheet.weapons'],
    ['tool', 'sheet.tools'],
    ['language', 'sheet.languages'],
  ] as const;
  const known = kinds
    .filter(([kind]) => sheet.proficiencies[kind].length > 0)
    .map(([kind, label]) => [t(label), sheet.proficiencies[kind].map((id) => nameOf(id, locale)).join(', ')] as const);
  const moves: (readonly [string, string])[] = [
    ...Object.entries(sheet.movement).map(([mode, n]) => [slugText(t, 'move', mode), distance(n)] as const),
    ...Object.entries(sheet.senses).map(([sense, n]) => [slugText(t, 'sense', sense), distance(n)] as const),
  ];
  if (sheet.size !== null) moves.push([t('sheet.size'), slugText(t, 'size', sheet.size)]);
  return (
    <>
      <Part title={t('sheet.proficiencies')}>
        <Lines lines={known} />
      </Part>
      {moves.length > 0 && (
        <Part title={t('sheet.sensesAndSpeeds')}>
          <Lines lines={moves} />
        </Part>
      )}
    </>
  );
}

export function Lines({ lines }: { readonly lines: readonly (readonly [string, string])[] }) {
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
export function Entries({ title, ids }: { readonly title: string, readonly ids: readonly string[] }) {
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
          <p key={id} className="entry">
            {nameOf(id, locale)}
          </p>
        );
      })}
    </Part>
  );
}

export function Warnings({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t, locale, distance } = useI18n();
  const { nameOf } = useContent();
  if (sheet.warnings.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {sheet.warnings.map((w, i) => {
        const params = { speed: distance(10), ...w.params, ...(typeof w.params['item'] === 'string' && { item: nameOf(w.params['item'], locale) }) };
        return <Warning key={`${w.code}-${i}`}>{slugText(t, 'warn', w.code) === w.code ? t('warn.other', { code: w.code }) : t(`warn.${w.code}` as MessageKey, params)}</Warning>;
      })}
    </div>
  );
}

/** What weighs on the character now: dying, exhaustion, conditions. */
export function State({ character, down }: { readonly character: Character, readonly down: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { successes, failures } = character.deathSaves;
  const conditions = Object.keys(character.conditions);
  if (!down && failures < 3 && character.exhaustion === 0 && conditions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {failures >= 3 ? <Badge tone="error">{t('play.dead')}</Badge> : null}
      {down && failures < 3 && <Badge tone="error">{t('play.down', { successes: String(successes), failures: String(failures) })}</Badge>}
      {character.exhaustion > 0 && <Badge tone="error">{t('play.exhaustion', { level: String(character.exhaustion) })}</Badge>}
      {conditions.map((id) => (
        <Badge tone="pending" key={id}>
          {nameOf(id, locale)}
        </Badge>
      ))}
    </div>
  );
}
