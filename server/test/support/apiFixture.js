import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';

const browserOrigin = 'http://127.0.0.1:5173';
const password = 'FixtureClave123';
const makeAccount = role => ({ role, email: randomUUID() + '@example.test', password });
export const testAccounts = { member: makeAccount('socio'), admin: makeAccount('admin'), visitor: makeAccount('socio') };
export const clubs = { first: randomUUID(), second: randomUUID() };
let owner, listener, base;
let seeded = false;
const outbox = [];

export function ownerQuery(sql, values) { return owner.query(sql, values); }
export function setMembershipStatus(slug, userId, status) {
  return ownerQuery(`UPDATE public.club_memberships m SET status=$3 FROM public.clubs c
    WHERE c.id=m.club_id AND c.slug=$1 AND m.user_id=$2`, [slug, userId, status]);
}

export function request(path, { cookie, ...options } = {}) {
  const headers = new Headers(options.headers);
  headers.set('Origin', browserOrigin);
  if (cookie) headers.set('Cookie', cookie);
  return fetch(new URL(path, base), { ...options, headers });
}

export function send(path, body, cookie, method = 'POST') {
  return request(path, { method, cookie, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

async function createAccount(account) {
  const legacy = { username: account.email, password, nombre: 'Socio', apellido: 'Prueba', edad: 30, telefono: '1100000000' };
  const prefix = account === testAccounts.visitor ? '/clubs/club-prueba' : '';
  const registration = await send(prefix + '/users/register', legacy);
  assert.equal(registration.status, 202, await registration.text());
  const message = outbox.find(mail => mail.to === account.email);
  const url = new URL(message.text.match(/https?:\/\/\S+/)[0]);
  if (prefix) assert.equal(url.searchParams.get('returnTo'), '/clubes/club-prueba/login');
  const token = new URLSearchParams(url.hash.slice(1)).get('token');
  assert.equal((await send('/auth/confirm-email', { token })).status, 204);
  const login = await send(prefix + '/users/login', { username: account.email, password });
  assert.equal(login.status, 200);
  account.id = (await login.json()).user.id;
  account.cookie = login.headers.get('set-cookie').split(';')[0];
}

function verifyTestUrls() {
  const values = [process.env.TEST_DATABASE_URL, process.env.TEST_DATABASE_MIGRATION_URL];
  assert.ok(values.every(Boolean), 'Set TEST_DATABASE_URL and TEST_DATABASE_MIGRATION_URL to an isolated loopback *_test database first.');
  const [runtime, migration] = values.map(value => new URL(value));
  for (const url of [runtime,migration]) {
    assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
    assert.match(url.pathname, /^\/\w+_test$/);
    assert.equal(url.search, '');
    assert.equal(url.hash, '');
  }
  assert.equal(runtime.host + runtime.pathname,migration.host + migration.pathname);
  assert.equal(runtime.username,'clubmanager_runtime');
  assert.equal(migration.username,'clubmanager_migrator');
}

async function startClubFixture() {
  if (seeded) return;
  owner = new pg.Client({ connectionString: process.env.TEST_DATABASE_MIGRATION_URL });
  await owner.connect();
  const { createApp } = await import('../../src/app.js');
  const { default: router } = await import('../../src/dependencies/index.js');
  listener = createApp({ router, auth: { clientOrigin: browserOrigin, mailer: { async sendMail(message) { outbox.push(message); } } } })
    .listen(0, '127.0.0.1');
  await once(listener, 'listening');
  base = 'http://127.0.0.1:' + listener.address().port;
  await owner.query('BEGIN');
  try {
    await owner.query(`INSERT INTO public.clubs(id,slug,name,signup_mode,published) VALUES
      ($1,'ranelagh','Club de prueba A','open',true),($2,'club-prueba','Club de prueba B','invitation',true)`, [clubs.first,clubs.second]);
    await owner.query(`INSERT INTO public.courts(club_id,name,sport,display_name) VALUES
      ($1,'futbol','futbol','Fútbol'),($2,'tenis-1','tenis','Tenis')`, [clubs.first,clubs.second]);
    await owner.query(`INSERT INTO public.court_schedules SELECT c.club_id,c.id,d.day,540,1440 FROM public.courts c
      CROSS JOIN generate_series(0,6) d(day) WHERE club_id=ANY($1)`, [[clubs.first,clubs.second]]);
    await owner.query(`INSERT INTO public.activities(club_id,name,description) VALUES
      ($1,'Actividad de prueba A','Prueba A'),($2,'Actividad de prueba B','Prueba B')`, [clubs.first,clubs.second]);
    await owner.query('COMMIT');
    seeded = true;
  } catch (error) { await owner.query('ROLLBACK'); throw error; }
  for (const account of Object.values(testAccounts)) await createAccount(account);
  await owner.query(`INSERT INTO public.club_memberships(club_id,user_id,role) VALUES
    ($1,$3,'admin'),($1,$4,'socio'),($2,$3,'socio'),($2,$4,'admin')`,
    [clubs.first,clubs.second,testAccounts.admin.id,testAccounts.member.id]);
}

// Only suites exercising club HTTP routes need the synthetic Ranelagh club.
// Bootstrap and migration suites can therefore inspect an empty test database.
export function describeClub(title, tests) {
  const suite = process.env.TEST_DATABASE_URL || process.env.TEST_DATABASE_MIGRATION_URL ? describe : describe.skip;
  suite(title, function () {
    before(async function () {
      this.timeout(20000);
      await startClubFixture();
    });
    tests.call(this);
  });
}

export const mochaHooks = {
  beforeAll() {
    if (!process.env.TEST_DATABASE_URL && !process.env.TEST_DATABASE_MIGRATION_URL) return;
    verifyTestUrls();
    Object.assign(process.env, {
      NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL, CLIENT_DEV_URL: browserOrigin,
      BILLING_LOCAL_SIMULATION: '', GMAILUSER: '', GMAILPASS: '',
    });
  },
  async afterAll() {
    if (listener) await new Promise(resolve => listener.close(resolve));
    if (!owner) return;
    try {
      if (seeded) {
        const emails = Object.values(testAccounts).map(account => account.email);
        const { rows } = await owner.query(`SELECT club_id FROM club_private.billing_contracts
          WHERE owner_id IN (SELECT id FROM club_private.accounts WHERE email=ANY($1))`, [emails]);
        const ids = [clubs.first,clubs.second,...rows.map(row => row.club_id)];
        await owner.query('BEGIN');
        for (const table of ['club_private.billing_simulated_payments','club_private.billing_contracts','public.reservations',
          'public.events','public.activities','public.courts','public.club_memberships']) {
          await owner.query('DELETE FROM ' + table + ' WHERE club_id=ANY($1)', [ids]);
        }
        await owner.query('DELETE FROM public.clubs WHERE id=ANY($1)', [ids]);
        await owner.query('DELETE FROM club_private.accounts WHERE email=ANY($1)', [emails]);
        const buckets = ['register','confirm','login'].flatMap(action => [action + ':ip:127.0.0.1', ...emails.map(email => action + ':email:' + email)]);
        const digests = buckets.map(bucket => createHash('sha256').update(bucket).digest());
        await owner.query('DELETE FROM club_private.auth_attempts WHERE bucket=ANY($1::bytea[])', [digests]);
        await owner.query('COMMIT');
      }
    } finally { await owner.end(); }
  },
};
