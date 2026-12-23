// The files of a campaign on a server: picked on this device and sent, or made there and saved here.
import { BACKUP_FILE_MAX, PACK_FILE_MAX, type PickedBackup, type PickedCampaign, type PickedPack } from '@twentide/server/bridge';
import { FileRefused, fileProblem } from '../dm/file-problem.ts';
import type { RemoteFiles } from '../dm/remote-bridge.ts';
import { download } from '../shared/download.ts';

const NAME_HEADER = 'X-File-Name';
const BACKUP_NAME = 'campaign.twentide-backup';

/** Asks for one file of this device; null when nothing is chosen. */
function askFile(accept: string): Promise<File | null> {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => done(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => done(null));
    input.click();
  });
}

async function ask(url: URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init).catch((failure: unknown) => {
    console.warn(failure);
    throw new FileRefused('unreachable');
  });
  if (response.ok) return response;
  const { error, detail } = (await response.json().catch(() => ({}))) as { readonly error?: unknown, readonly detail?: unknown };
  throw new FileRefused(fileProblem(error), typeof detail === 'string' ? detail : '');
}

export const sendFile = async <T>(url: URL, file: File): Promise<T> =>
  (await (await ask(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', [NAME_HEADER]: encodeURIComponent(file.name) }, body: file })).json()) as T;

/** Asks for a backup of this device and sends it to `url`; null when the DM cancels. `sending`: one was chosen. */
async function sendBackup<T>(url: URL, sending: () => void = () => {}): Promise<T | null> {
  // No filter: a phone does not know the ending of our backups, and would offer none.
  const file = await askFile('');
  if (!file) return null;
  if (file.size > BACKUP_FILE_MAX) throw new FileRefused('tooBig');
  sending();
  return sendFile<T>(url, file);
}

/** Sends a backup to make a campaign from, which `importCampaign` then does. */
export const pickCampaign = (sending: () => void): Promise<PickedCampaign | null> => sendBackup(new URL('/api/campaigns/backup', location.href), sending);

/** `page`: the address of the campaign's page. */
export function campaignFiles(page: string): RemoteFiles {
  const [pack, backup] = [new URL('dm/pack', page), new URL('dm/backup', page)];
  return {
    pickPack: async () => {
      const file = await askFile('.json,application/json');
      if (!file) return null;
      return file.size > PACK_FILE_MAX ? { problem: 'tooBig', detail: file.name } : sendFile<PickedPack>(pack, file);
    },
    pickBackup: () => sendBackup<PickedBackup>(backup),
    saveBackup: async () => {
      const response = await ask(backup);
      const content = await response.blob().catch(() => {
        throw new FileRefused('unreachable');
      });
      download(decodeURIComponent(response.headers.get(NAME_HEADER) ?? BACKUP_NAME), content);
    },
  };
}
