// The actions anyone can take in a fight. The vendor's data have no entries for them: the names and texts are those of
// the rules glossary of the two official PDFs.
import type { Draft } from './from-engine.ts';

const action = (en: readonly [string, string], it: readonly [string, string]): Omit<Draft, 'data'> => ({
  kind: 'rule',
  text: { en: { name: en[0], desc: en[1] }, it: { name: it[0], desc: it[1] } },
});

export const ACTION_ENTRIES: Readonly<Record<string, Omit<Draft, 'data'>>> = {
  'srd52:rule/dash': action(
    [
      'Dash',
      'When you take the Dash action, you gain extra movement for the current turn. The increase equals your Speed after applying any modifiers. With a Speed of 30 feet, for example, you can move up to 60 feet on your turn if you Dash. If your Speed of 30 feet is reduced to 15 feet, you can move up to 30 feet this turn if you Dash.\n\nIf you have a special speed, such as a Fly Speed or Swim Speed, you can use that speed instead of your Speed when you take this action. You choose which speed to use each time you take it.',
    ],
    [
      'Scatto',
      "Quando il personaggio effettua l'azione di Scatto, ottiene del movimento extra per il turno in corso. Questo incremento è pari alla sua velocità, dopo avere applicato eventuali modificatori. Per esempio, se il personaggio ha una velocità di 9 metri, nel suo turno può muoversi fino a 18 metri se scatta. Se il personaggio ha una velocità di 9 metri che viene ridotta a 4,5 metri, nel suo turno può muoversi fino a 9 metri se scatta.\n\nSe il personaggio possiede una velocità speciale, come una velocità di volo o di nuoto, può usarla in sostituzione alla sua velocità quando effettua questa azione. Ogni volta che effettua l'azione, può scegliere quale velocità utilizzare.",
    ],
  ),
  'srd52:rule/disengage': action(
    ['Disengage', 'If you take the Disengage action, your movement doesn’t provoke Opportunity Attacks for the rest of the current turn.'],
    ['Disimpegno', "Se il personaggio effettua un'azione di Disimpegno, il suo movimento non provoca attacchi di opportunità per il resto del turno in corso."],
  ),
  'srd52:rule/dodge': action(
    [
      'Dodge',
      'If you take the Dodge action, you gain the following benefits: until the start of your next turn, any attack roll made against you has Disadvantage if you can see the attacker, and you make Dexterity saving throws with Advantage.\n\nYou lose these benefits if you have the Incapacitated condition or if your Speed is 0.',
    ],
    [
      'Schivata',
      "Se il personaggio effettua l'azione di Schivata, ottiene i seguenti benefici: fino all'inizio del suo turno successivo, ogni tiro per colpire effettuato contro il personaggio subisce svantaggio se il personaggio è in grado di vedere l'attaccante, e ogni suo tiro salvezza su Destrezza dispone di vantaggio.\n\nIl personaggio perde questi benefici se è incapacitato o se la sua velocità scende a 0.",
    ],
  ),
  'srd52:rule/help': action(
    [
      'Help',
      'When you take the Help action, you do one of the following.\n\nAssist an Ability Check. Choose one of your skill or tool proficiencies and one ally who is near enough for you to assist verbally or physically when they make an ability check. That ally has Advantage on the next ability check they make with the chosen skill or tool. This benefit expires if the ally doesn’t use it before the start of your next turn. The GM has final say on whether your assistance is possible.\n\nAssist an Attack Roll. You momentarily distract an enemy within 5 feet of you, giving Advantage to the next attack roll by one of your allies against that enemy. This benefit expires at the start of your next turn.',
    ],
    [
      'Aiuto',
      "Quando il personaggio effettua l'azione di Aiuto, può scegliere di fare una di queste cose.\n\nAiuto a una prova di caratteristica. Il personaggio sceglie una delle competenze in un'abilità (o in uno strumento) e un alleato sufficientemente vicino da poter aiutare verbalmente o fisicamente quando questi effettua una prova di caratteristica. L'alleato dispone di vantaggio alla successiva prova di caratteristica che effettua con l'abilità o lo strumento scelto. Questo beneficio termina se l'alleato non lo utilizza prima dell'inizio del turno successivo del personaggio. Il GM ha l'ultima parola sulla possibilità dell'aiuto da parte del personaggio.\n\nAiuto a un tiro per colpire. Il personaggio distrae momentaneamente un nemico entro 1,5 metri da sé, fornendo vantaggio al tiro per colpire successivo di uno dei suoi alleati contro il nemico. Questo beneficio termina all'inizio del turno successivo del personaggio.",
    ],
  ),
  'srd52:rule/hide': action(
    [
      'Hide',
      'With the Hide action, you try to hide yourself. To do so, you must succeed on a DC 15 Dexterity (Stealth) check while you’re Heavily Obscured or behind Three-Quarters Cover or Total Cover, and you must be out of any enemy’s line of sight; if you can see a creature, you can discern whether it can see you.\n\nOn a successful check, you have the Invisible condition while hidden. Make note of your check’s total, which is the DC for a creature to find you with a Wisdom (Perception) check.\n\nYou stop being hidden immediately after any of the following occurs: you make a sound louder than a whisper, an enemy finds you, you make an attack roll, or you cast a spell with a Verbal component.',
    ],
    [
      'Nascondersi',
      "Con l'azione di Nascondersi, il personaggio cerca di nascondersi. Per farlo, deve superare una prova di Destrezza (Furtività) con CD 15 mentre si trova in un'area pesantemente oscurata o dietro tre quarti di copertura o dietro copertura totale; inoltre, deve essere fuori dal campo visivo di qualsiasi nemico. Se il personaggio è in grado di vedere una creatura, può capire se anch'essa è in grado di vederlo.\n\nSe la prova viene superata, il personaggio ha la condizione \"invisibile\" finché resta nascosto. Prendi nota del risultato totale della prova: questo costituisce la CD contro cui la creatura deve superare una prova di Saggezza (Percezione) per trovare il personaggio.\n\nIl personaggio non è più nascosto quando si verifica uno dei seguenti eventi: il personaggio emette un suono più forte di un sussurro, effettua un tiro per colpire, lancia un incantesimo con una componente verbale o viene trovato da un nemico.",
    ],
  ),
};
