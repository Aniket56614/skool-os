import EmbeddedPostgres from 'embedded-postgres';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

const envPath = resolve('.env');
if (!existsSync(envPath)) {
  const password = randomBytes(24).toString('hex');
  const url = `postgresql://postgres:${password}@127.0.0.1:54329/skool_demo?connection_limit=10`;
  writeFileSync(envPath, `DATABASE_URL="${url}"\nDIRECT_URL="${url}"\nAUTH_SECRET="${randomBytes(48).toString('hex')}"\nAPP_URL="http://127.0.0.1:3000"\nAPP_ENV="development"\nMESSAGING_PROVIDER="console"\n`, { flag: 'wx' });
}
const env = readFileSync(envPath, 'utf8');
const url = new URL(env.match(/^DATABASE_URL="?([^"\r\n]+)/m)?.[1] || '');
if (url.hostname !== '127.0.0.1' || url.port !== '54329' || url.pathname !== '/skool_demo') throw new Error('Refusing to start against a non-demo database.');
const databaseDir = resolve('work/local/postgres');
const pg = new EmbeddedPostgres({ databaseDir, port: 54329, user: 'postgres', password: url.password, persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-h', '127.0.0.1'], onLog: () => {}, onError: message => console.error(String(message)) });
if (!existsSync(resolve(databaseDir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
const client = pg.getPgClient();
await client.connect();
const result = await client.query("SELECT 1 FROM pg_database WHERE datname = 'skool_demo'");
await client.end();
if (!result.rows.length) await pg.createDatabase('skool_demo');
console.log('Local demo PostgreSQL ready on 127.0.0.1:54329.');
const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 60_000);
