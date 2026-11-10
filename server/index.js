// Starts the server. On a first run outside production, the demo data is created automatically.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { buildDemoDb, DEMO_ACCOUNTS, seedBase } from './seed.js';
import { hashPassword } from './auth.js';

const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3000);
const dbPath = process.env.WB_DB || join(dirname(fileURLToPath(import.meta.url)), '../data/waterbonia.db');

let db = openDb(dbPath);
const isEmpty = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
// demo data from before the station's real price list is rebuilt, since it cannot be used as it is
const outdated = !db.prepare('PRAGMA table_info(items)').all().some((c) => c.name === 'track_stock');

if ((isEmpty || outdated) && !production) {
  console.log('Creating demo data...');
  db.close();
  console.log(`Created ${buildDemoDb(dbPath)}.`);
  db = openDb(dbPath);
} else if (isEmpty) {
  // Production starts with the catalogue and one manager, with no demo people or accounts.
  const password = process.env.WB_ADMIN_PASSWORD;
  if (!password || password.length < 12) {
    console.error('Set WB_ADMIN_PASSWORD (12 characters or more) to create the first manager account.');
    process.exit(1);
  }
  seedBase(db);
  db.prepare("INSERT INTO users (username, password_hash, full_name, phone, role, created_at) VALUES ('manager', ?, 'Station manager', '', 'manager', ?)").run(hashPassword(password), new Date().toISOString());
}

const { app } = createApp(db, { demoAccounts: production ? null : DEMO_ACCOUNTS, shareDemo: process.env.WB_SHARE_DEMO === '1', secureCookies: production });
// behind a proxy or tunnel, so that sign-in limits count each person and not the proxy
app.set('trust proxy', production ? 1 : 'loopback');

app.listen(port, () => console.log(`Waterbonia is running at http://localhost:${port}`));
