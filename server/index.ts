// Starts SaafStop: the API and the Vite dev server on one port.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApp } from './app';
import { DB } from './db';
import { Services } from './services';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT ?? 3000);
const DB_FILE = process.env.SAAFSTOP_DB ?? path.join(root, 'data', 'saafstop.sqlite');

const db = await DB.open(DB_FILE);
const svc = new Services(db);
if (!svc.isSeeded()) {
  svc.reset();
  db.persistNow();
  console.log('  Seeded a fresh demo database.');
}

const app = createApp(svc);
const server = http.createServer(app);
const vite = await createViteServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  server: { middlewareMode: true, hmr: { server } },
  appType: 'spa',
});
app.use(vite.middlewares);
app.use(express.static(path.join(root, 'public')));

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is busy. Stop the other process or run: PORT=3001 npm run dev\n`);
    process.exit(1);
  }
  throw e;
});

server.listen(PORT, () => {
  console.log(`\n  SaafStop is running\n  App:    http://localhost:${PORT}\n  Admin:  http://localhost:${PORT}/admin\n  DB:     ${path.relative(root, DB_FILE)}\n`);
});

const shutdown = () => {
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
