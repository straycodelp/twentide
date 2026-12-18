/** The picks after a click: one to take replaces, more add up to `choose`; a click on a pick takes it back. */
export function togglePick<T>(picked: readonly T[], value: T, choose: number): readonly T[] {
  if (picked.includes(value)) return picked.filter((p) => p !== value);
  if (choose === 1) return [value];
  return picked.length < choose ? [...picked, value] : picked;
}

/** A stored list without one of its entries; null takes the whole choice back. */
export function withoutAt<T>(list: readonly T[], at: number): readonly T[] | null {
  const rest = list.filter((_, i) => i !== at);
  return rest.length > 0 ? rest : null;
}
