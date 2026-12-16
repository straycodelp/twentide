// Appends facts to the database at argv[2] until killed, printing the sequence number of each append once it resolves.
import { SqliteStorage } from '../../src/storage.ts';

const storage = new SqliteStorage(process.argv[2] ?? '');
for (let seq = 1; ; seq++) {
  await storage.append({ epoch: 'E1', seq, prev: 'p', sv: 1, time: seq, kind: 'system', system: { type: 'clamp' }, status: 'accepted', effects: [], sig: 's' });
  process.stdout.write(`${seq}\n`);
}
