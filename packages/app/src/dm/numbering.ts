// The names of several copies of one monster: numbered after those already in the fight, so players tell them apart.

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `count` names for `base`. A lone copy with no namesake keeps the plain name; otherwise the copies are numbered after
 * the highest number among `existing` (a plain namesake counts as 1).
 */
export function numberedNames(base: string, count: number, existing: readonly string[]): string[] {
  const same = new RegExp(`^${escape(base)}(?: (\\d+))?$`);
  const highest = existing.reduce((top, name) => {
    const match = same.exec(name);
    return match === null ? top : Math.max(top, match[1] === undefined ? 1 : Number(match[1]));
  }, 0);
  if (highest === 0 && count === 1) return [base];
  return Array.from({ length: count }, (_, i) => `${base} ${highest + i + 1}`);
}
