// The sign of each state in the order of a fight. The shape tells the state; the colour only how much it weighs.
import {
  ArrowDownToLine, Ban, Bandage, BatteryLow, CircleAlert, EarOff, EyeOff, FlaskConical, Ghost, Grab, Heart, HeartPulse, Link, Moon, Mountain, ScanEye, Shell, Skull, Sparkles, Zap,
  type LucideIcon,
} from 'lucide-react';

export interface Sign {
  readonly icon: LucideIcon
  readonly tone: string
}

const OUT = 'text-error';
const HINDERED = 'text-pending';
const NEUTRAL = 'text-muted-foreground';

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
  dying: { icon: HeartPulse, tone: OUT },
  stable: { icon: Bandage, tone: 'text-success' },
  dead: { icon: Skull, tone: OUT },
} as const satisfies Record<string, Sign>;

/** Spells and other effects have no end of names, so they share one sign. */
export const SPELL_SIGN: Sign = { icon: Sparkles, tone: NEUTRAL };

export const UNKNOWN_SIGN: Sign = { icon: CircleAlert, tone: HINDERED };

export const conditionSign = (id: string): Sign => CONDITIONS[id.replace('srd52:condition/', '')] ?? UNKNOWN_SIGN;

/** A state that leaves a creature out of the fight: told before the others. */
export const takesOut = (sign: Sign): boolean => sign.tone === OUT;
