// A service with one account and no campaign, until its input closes: prints the link that signs it in, then one for
// each address it is given on a line, or the plan it gives for a line such as `plan sam@example.com campaigns=1`.
//   node run.mjs <data> <worker> <pack> <app> <port> <origin>
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { signInLink } from '../../../server/src/service/api.ts';
import { accountsSecret, DATABASE_FILE, NO_LIMITS, Operator, parseServiceKeys, Service, SERVICE_LIMITS, ServiceDatabase } from '@twentide/server/service';

const [dir, worker, pack, appDir, port, origin] = process.argv.slice(2) as [string, string, string, string, string, string];
const keys = parseServiceKeys(randomBytes(32).toString('base64url'));
const service = Service.open({ dir, worker, packs: [pack], appDir, origin, keys, code: 'e2e', mailer: async () => {}, limits: { recheckMs: 500 } });
await service.listen('127.0.0.1', Number(port));
const database = new ServiceDatabase(join(dir, DATABASE_FILE));
const signIns = database.signIns({ origin, registration: 'invite', secret: accountsSecret(keys), emailsPerDay: SERVICE_LIMITS.emailsPerDay });
const link = async (email: string): Promise<void> => void process.stdout.write(`${signInLink(origin, await signIns.operatorLink(email))}\n`);
const operator = new Operator({ database, dir, plan: NO_LIMITS });
await link('sam@example.com');
for await (const line of createInterface(process.stdin)) {
  const [command, email = '', ...words] = line.split(' ');
  if (command === 'plan') process.stdout.write(`${operator.plan(email, words)}\n`);
  else await link(line);
}
database.close();
await service.stop();
process.exit(0);
