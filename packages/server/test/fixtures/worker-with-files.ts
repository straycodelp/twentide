// The process of a campaign whose DM saves and picks one backup, in the campaign's folder.
import { join } from 'node:path';
import { runCampaign } from '../../src/service/campaign-process.ts';

runCampaign({
  files: (dir) => ({
    pickPack: async () => null,
    pickBackup: async () => join(dir, 'saved.twentide'),
    saveBackup: async () => join(dir, 'saved.twentide'),
    pickBackupFolder: async () => null,
  }),
});
