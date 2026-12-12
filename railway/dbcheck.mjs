// One connection attempt to DATABASE_URL with the app's own `pg` client.
// Prints one line saying what happened (never the password) and exits with
//   0  connected
//   2  not reachable yet (starting, DNS not ready, refused): try again shortly
//   3  reached but refused (wrong password, no such database, bad URL): the deployer
//      has to change a variable
import { createRequire } from 'node:module';

const require = createRequire('/app/server.js');
const { Client } = require('pg');

const url = process.env.DATABASE_URL || '';
let host = '?';
try {
  const u = new URL(url);
  host = `${u.hostname}:${u.port || 5432}${u.pathname}`;
} catch {
  console.log('DATABASE_URL is not a valid URL.');
  process.exit(3);
}

const client = new Client({ connectionString: url, connectionTimeoutMillis: 8000 });
const transient = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', '57P03']);
try {
  await client.connect();
  const r = await client.query('select current_database() as db, version() as v');
  console.log(`Connected to ${r.rows[0].db} at ${host} (${String(r.rows[0].v).split(' ').slice(0, 2).join(' ')}).`);
  await client.end();
  process.exit(0);
} catch (e) {
  const code = e.code || '';
  const text = String(e.message || e).replace(url, '[DATABASE_URL]').split('\n')[0];
  if (transient.has(code) || /timeout|terminated unexpectedly/i.test(text)) {
    console.log(`Postgres at ${host} is not reachable yet (${code || text}).`);
    process.exit(2);
  }
  const hint = {
    '28P01': 'The password in DATABASE_URL is wrong.',
    '28000': 'Postgres refused this user.',
    '3D000': 'The database named in DATABASE_URL does not exist.',
  }[code];
  console.log(`Postgres at ${host} refused the connection: ${hint ? `${hint} ` : ''}(${code ? `${code}: ` : ''}${text})`);
  process.exit(3);
}
