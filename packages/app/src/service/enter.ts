// The way in to a campaign the account plays in, on a device that may never have had its link.
import { openDeviceStore } from '../player/device-store.ts';
import { parseHash } from '../player/join.ts';
import { playerPage } from '../route.ts';
import { invitationTo } from './api.ts';

/** Leaves the invitation where the page of the campaign finds it, as if its link had been opened there. */
export async function enterAsPlayer(slug: string): Promise<void> {
  const { invitation, name } = await invitationTo(slug);
  const parsed = parseHash(new URL(invitation).hash);
  if (parsed.kind !== 'ok') throw new Error('the invitation cannot be read');
  const store = await openDeviceStore(playerPage(slug));
  await store.saveInvitation(parsed.invitation, name);
}
