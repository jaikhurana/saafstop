// npm run seed - resets data/saafstop.sqlite to the demo seed (stop the dev server first).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB } from '../server/db';
import { Services } from '../server/services';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.env.SAAFSTOP_DB ?? path.join(root, 'data', 'saafstop.sqlite');
const db = await DB.open(file);
const svc = new Services(db);
svc.reset();
db.close();
console.log(`Reset ${path.relative(root, file)} to the demo seed.`);
