/**
 * What a click on mark `index` of a row asks for, where the spent ones come first, as they are ticked on a paper sheet:
 * a free one is spent with all before it, a spent one is given back with all after it. Positive is how many to spend,
 * negative how many to give back.
 */
export function pipClick(index: number, max: number, used: number): number {
  const wanted = index < Math.min(used, max) ? index : index + 1;
  return wanted - used;
}
