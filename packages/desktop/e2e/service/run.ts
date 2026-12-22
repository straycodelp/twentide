// A service with two campaigns, until its input closes: prints their links.
//   node run.mjs <data> <worker> <pack> <app> <port> <origin>
import { randomBytes } from 'node:crypto';
import { parseServiceKeys, Service } from '@twentide/server/service';

const [dir, worker, pack, appDir, port, origin] = process.argv.slice(2) as [string, string, string, string, string, string];
const service = Service.open({ dir, worker, packs: [pack], appDir, origin, keys: parseServiceKeys(randomBytes(32).toString('base64url')), code: 'e2e', mailer: async () => {} });
await service.listen('127.0.0.1', Number(port));
const made = await Promise.all(['The Keep', 'The Marsh'].map((name) => service.create({ name, dmName: 'Sam' })));
process.stdout.write(`${JSON.stringify(made.map(({ invitation }) => invitation))}\n`);
process.stdin.resume();
process.stdin.once('end', () => void service.stop().then(() => process.exit(0)));
