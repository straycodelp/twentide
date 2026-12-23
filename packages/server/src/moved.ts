// The mark of a campaign taken to a server: here it does not open by itself, or it would go on in two places.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CampaignRecord } from './campaign.ts';

/** Outside the campaign's database, whose backups must not carry it. */
const FILE = 'moved.json';

export interface Moved {
  readonly campaign: string
  readonly name: string
  /** ISO 8601. */
  readonly at: string
}

export function keepMoved(dir: string, { id, name }: CampaignRecord, now: Date): Moved {
  const moved: Moved = { campaign: id, name, at: now.toISOString() };
  writeFileSync(join(dir, FILE), JSON.stringify(moved, null, 2));
  return moved;
}

export const forgetMoved = (dir: string): void => rmSync(join(dir, FILE), { force: true });

/** The mark, when it is of this campaign. One that cannot be read is none: the campaign opens. */
export function movedMark(dir: string, { id, name }: CampaignRecord): Moved | null {
  try {
    const { campaign, at } = JSON.parse(readFileSync(join(dir, FILE), 'utf8')) as Partial<Record<string, unknown>>;
    return campaign === id && typeof at === 'string' ? { campaign: id, name, at } : null;
  } catch {
    return null;
  }
}
