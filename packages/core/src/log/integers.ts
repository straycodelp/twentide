// "Numbers in commands, facts and state are integers": safe integers only, so every platform reads them
// alike and no rounding can split two devices' states.
import { assertJson } from '../encoding/json.ts';
import { LogError } from './errors.ts';

export function assertIntegerJson(value: unknown, what: string): void {
  try {
    assertJson(value);
  } catch (error) {
    throw new LogError('format', `${what}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const visit = (v: unknown, path: string): void => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw new LogError('format', `${what}${path}: ${v} is not a safe integer`);
    } else if (Array.isArray(v)) {
      v.forEach((item, i) => visit(item, `${path}[${i}]`));
    } else if (v !== null && typeof v === 'object') {
      for (const [k, item] of Object.entries(v)) visit(item, `${path}.${k}`);
    }
  };
  visit(value, '');
}

export function assertCounter(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 1) throw new LogError('format', `${what} must be a positive integer`);
}
