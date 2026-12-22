// The process of a campaign whose DM lets in whoever asks, and gives each a character named after the campaign.
import { newId, toBase64Url } from '@twentide/core';
import { runCampaign } from '../../../server/src/service/campaign-process.ts';

const random = (): Uint8Array => crypto.getRandomValues(new Uint8Array(16));
const seen = new Set<string>();

runCampaign({ changed: (desk) => {
  const { waiting, campaign } = desk.snapshot();
  for (const { key, name } of waiting) {
    if (seen.has(key)) continue;
    seen.add(key);
    const person = toBase64Url(random());
    const character = newId('chr', random());
    void (async () => {
      await desk.submit('addMember', { person, name });
      await desk.submit('createCharacter', {
        id: character,
        name: `${name} of ${campaign?.name}`,
        species: 'srd52:species/human',
        background: 'srd52:background/sage',
        abilities: { str: 10, dex: 14, con: 14, int: 16, wis: 12, cha: 8 },
        class: 'srd52:class/wizard',
        hp: 'average',
      });
      await desk.submit('assignCharacter', { character, person });
      await desk.submit('admitDevice', { device: key, person });
    })();
  }
} });
