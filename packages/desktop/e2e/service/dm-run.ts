// A service with one account and no campaign, until its input closes: prints the link that signs it in.
//   node run.mjs <data> <worker> <pack> <app> <port> <origin>
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { signInLink } from '../../../server/src/service/api.ts';
import { accountsSecret, DATABASE_FILE, parseServiceKeys, Service, SERVICE_LIMITS, ServiceDatabase } from '@twentide/server/service';

const [dir, worker, pack, appDir, port, origin] = process.argv.slice(2) as [string, string, string, string, string, string];
const keys = parseServiceKeys(randomBytes(32).toString('base64url'));
const service = Service.open({ dir, worker, packs: [pack], appDir, origin, keys, code: 'e2e', mailer: async () => {} });
await service.listen('127.0.0.1', Number(port));
const database = new ServiceDatabase(join(dir, DATABASE_FILE));
const signIns = database.signIns({ origin, registration: 'invite', secret: accountsSecret(keys), emailsPerDay: SERVICE_LIMITS.emailsPerDay });
process.stdout.write(`${signInLink(origin, await signIns.operatorLink('sam@example.com'))}\n`);
database.close();
process.stdin.resume();
process.stdin.once('end', () => void service.stop().then(() => process.exit(0)));
