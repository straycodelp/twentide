// The log whole, for tests: the program reads it a piece at a time.
import type { Fact, Log, LogPoint, Storage } from '../src/index.ts';
import { commandKey } from '../src/index.ts';

export async function factsOf(storage: Pick<Storage, 'facts'>, after: LogPoint | null = null): Promise<Fact[]> {
  const facts: Fact[] = [];
  for await (const fact of storage.facts(after)) facts.push(fact);
  return facts;
}

/** `facts` as a storage gives them. */
export const logOf = (facts: readonly Fact[]): Log => ({
  async *facts() {
    yield* facts;
  },
  commandFacts: async (key) => facts.filter((f) => (f.command && commandKey(f.command) === key) || f.resolves === key),
});
