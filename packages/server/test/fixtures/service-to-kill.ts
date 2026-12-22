// A service in a process of its own, to be killed: makes a campaign unless given one, connects to it and says so.
//   node service-to-kill.mjs <data> <key> <pack> <worker> [slug]
import { WebSocket } from 'ws';
import { parseServiceKeys, Service } from '../../src/service/index.ts';

const [dir, key, pack, worker, known] = process.argv.slice(2) as [string, string, string, string, string?];
const service = Service.open({ dir, keys: parseServiceKeys(key), packs: [pack], code: 'test', appDir: null, origin: 'http://localhost', worker, mailer: async () => {} });
const port = await service.listen('127.0.0.1', 0);
const { slug, invitation } = known ? { slug: known, invitation: null } : await service.create({ name: 'Killed', dmName: 'Sam' });
const socket = new WebSocket(`ws://127.0.0.1:${port}/c/${slug}/table`);
await new Promise((done, fail) => {
  socket.once('pong', done);
  socket.once('error', fail);
  socket.once('open', () => socket.ping());
});
process.stdout.write(`${JSON.stringify({ slug, invitation, port, pid: service.running.get(slug) })}\n`);
setInterval(() => {}, 1000);
