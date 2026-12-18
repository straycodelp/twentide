/**
 * What a click on pip `index` of a row asks for, where the pips left come first and the spent ones after them: a
 * pip that is left is spent with all after it, a spent one is given back with all before it. Positive is how many
 * to spend, negative how many to give back.
 */
export function pipClick(index: number, max: number, used: number): number {
  const left = Math.max(0, max - used);
  const wanted = index < left ? index : index + 1;
  return max - wanted - used;
}
