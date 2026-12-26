// The sign of each state in the order of a fight. The shape tells the state; the colour only how much it weighs.
import {
  ArrowDownToLine, Ban, Bandage, BatteryLow, CircleAlert, EarOff, EyeOff, FlaskConical, Ghost, Grab, Heart, HeartPulse, Link, Moon, Mountain, ScanEye, Shell, Skull, Sparkles, Zap,
  type LucideIcon,
} from 'lucide-react';
import { BAND_TEXT } from '../ui/health.ts';
import type { Tone } from '../ui/kit.tsx';

export interface Sign {
  readonly icon: LucideIcon
  readonly tone: string
}

const OUT = 'text-error';
/** At 0 hit points, in the colour their number has. */
const DOWN = BAND_TEXT.down;
const HINDERED = 'text-pending';
const NEUTRAL = 'text-muted-foreground';
const TONES: Readonly<Record<string, Tone>> = { [OUT]: 'error', [HINDERED]: 'pending' };

const CONDITIONS: Readonly<Record<string, Sign>> = {
  blinded: { icon: EyeOff, tone: HINDERED },
  charmed: { icon: Heart, tone: HINDERED },
  deafened: { icon: EarOff, tone: HINDERED },
  exhaustion: { icon: BatteryLow, tone: HINDERED },
  frightened: { icon: Ghost, tone: HINDERED },
  grappled: { icon: Grab, tone: HINDERED },
  incapacitated: { icon: Ban, tone: OUT },
  invisible: { icon: ScanEye, tone: NEUTRAL },
  paralyzed: { icon: Zap, tone: OUT },
  petrified: { icon: Mountain, tone: OUT },
  poisoned: { icon: FlaskConical, tone: HINDERED },
  prone: { icon: ArrowDownToLine, tone: HINDERED },
  restrained: { icon: Link, tone: HINDERED },
  stunned: { icon: Shell, tone: OUT },
  unconscious: { icon: Moon, tone: OUT },
};

export const LIFE_SIGNS = {
  dying: { icon: HeartPulse, tone: DOWN },
  stable: { icon: Bandage, tone: 'text-success' },
  dead: { icon: Skull, tone: DOWN },
} as const satisfies Record<string, Sign>;

/** Spells and other effects have no end of names, so they share one sign. */
export const SPELL_SIGN: Sign = { icon: Sparkles, tone: NEUTRAL };

export const UNKNOWN_SIGN: Sign = { icon: CircleAlert, tone: HINDERED };

export const conditionSign = (id: string): Sign => CONDITIONS[id.replace('srd52:condition/', '')] ?? UNKNOWN_SIGN;

/** The badge of a condition weighs as its sign does. */
export const conditionTone = (id: string): Tone => TONES[conditionSign(id).tone] ?? 'neutral';

/** A state that leaves a creature out of the fight: told before the others. */
export const takesOut = (sign: Sign): boolean => sign.tone === OUT || sign.tone === DOWN;
