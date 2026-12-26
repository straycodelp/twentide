// Distances are kept in feet; a device shows them in feet or metres (the Italian books count 5 ft as 1.5 m).
export type Unit = 'ft' | 'm';

export const UNITS: readonly Unit[] = ['ft', 'm'];

const METRES_PER_FOOT = 0.3;

export function detectUnit(stored: string | null, locale: string): Unit {
  if (stored === 'ft' || stored === 'm') return stored;
  return locale === 'it' ? 'm' : 'ft';
}

/** A distance in feet as text in `unit`: `30 ft`, `9 m`, `4.5 m` (`4,5 m` in Italian). */
export function formatDistance(feet: number, unit: Unit, locale: string = 'en'): string {
  if (unit === 'ft') return `${feet} ft`;
  const metres = Math.round(feet * METRES_PER_FOOT * 10) / 10;
  return `${metres.toLocaleString(locale)} m`;
}
