// What a feature or a spell takes of a turn: said by its entry, else read from its text, in English or Italian.

export const ACTIVATIONS = ['action', 'bonus', 'reaction'] as const;
export type Activation = (typeof ACTIVATIONS)[number];

const IN_TEXT: Readonly<Record<Activation, RegExp>> = {
  action: /\bas an? (?:magic )?action\b|\btake an? (?:magic )?action to\b|\bcome azione(?! bonus)\b/i,
  bonus: /\bas a bonus action\b|\b(?:use|take) a bonus action to\b|\bcome azione bonus\b|\b(?:usa|usare|utilizza|utilizzare) un['’]azione bonus per\b/i,
  reaction: /\bas a reaction\b|\b(?:use|take) (?:a|your) reaction\b|\bcome reazione\b|\b(?:usa|usare|utilizza|utilizzare) (?:una|la sua) reazione\b/i,
};

const CASTING: Readonly<Record<Activation, RegExp>> = {
  action: /^(?:1 )?(?:action|azione)\b(?! bonus)/i,
  bonus: /^(?:1 )?(?:bonus action|azione bonus)\b/i,
  reaction: /^(?:1 )?(?:reaction|reazione)\b/i,
};

const isActivation = (value: unknown): value is Activation => ACTIVATIONS.some((a) => a === value);

/** `said` is the entry's own word on it; a text may name more than one. */
export function activationsOf(said: unknown, text: string): readonly Activation[] {
  return isActivation(said) ? [said] : ACTIVATIONS.filter((a) => IN_TEXT[a].test(text));
}

/** Null for a spell that takes longer than a turn. */
export const castingActivation = (castingTime: string): Activation | null => ACTIVATIONS.find((a) => CASTING[a].test(castingTime.trim())) ?? null;
