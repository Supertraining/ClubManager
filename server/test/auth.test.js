import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import pg from 'pg';

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_DATABASE_MIGRATION_URL;
const suite = runtimeUrl || migrationUrl ? describe : describe.skip;
const clientOrigin = 'http://localhost:5173';
const adminOrigin = 'http://127.0.0.1:5174';
const password = 'PruebaSecreta123';
const newPassword = 'OtraClaveSegura234';
const cookieValue = response => response.headers.get('set-cookie')?.split(';')[0];
const digest = value => createHash('sha256').update(value).digest();

async function readLog(filename) {
  try { return await readFile(new URL('../src/log/' + filename, import.meta.url), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

suite('Auth session', function () {
  this.timeout(20000);
  let owner, pool, listener, origin;
  const outbox = [];
  const addresses = [];
  let options;

  async function start() {
    const { createApp } = await import('../src/app.js');
    const router = express.Router().post('/club-write', (_req, res) => res.sendStatus(204));
    const server = createApp({ router, auth: options }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
  }
  before(async () => {
    const urls = [runtimeUrl, migrationUrl].map(value => new URL(value));
    for (const url of urls) {
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
      assert.match(url.pathname, /^\/\w+_test$/);
      assert.equal(url.search, '');
    }
    assert.equal(urls[0].host + urls[0].pathname, urls[1].host + urls[1].pathname);
    const { createDbContext, createPostgresPool } = await import('../src/config/postgres.js');
    owner = new pg.Client({ connectionString: migrationUrl });
    await owner.connect();
    pool = createPostgresPool(runtimeUrl);
    options = {
      withDbContext: createDbContext(pool), clientOrigin, adminOrigin,
      mailer: { async sendMail(message) { outbox.push(message); } },
    };
    listener = await start();
    origin = 'http://127.0.0.1:' + listener.address().port;
  });
  after(async () => {
    await new Promise(resolve => listener ? listener.close(resolve) : resolve());
    if (owner && addresses.length) {
      await owner.query('DELETE FROM club_private.accounts WHERE email = ANY($1)', [addresses]);
      const actions = ['register', 'login', 'resend', 'forgot', 'change', 'reset', 'confirm'];
      for (const action of actions) {
        const keys = [digest(action + ':ip:127.0.0.1'), ...addresses.map(email => digest(action + ':email:' + email))];
        await owner.query('DELETE FROM club_private.auth_attempts WHERE bucket = ANY($1::bytea[])', [keys]);
      }
    }
    await pool?.end();
    await owner?.end();
  });
  function identity() {
    const email = randomUUID() + '@example.test';
    addresses.push(email);
    return { email, password, firstName: 'Ana', lastName: 'Prueba', age: 31, phone: '1123456789' };
  }
  function call(path, body, { cookie, method = body ? 'POST' : 'GET', from = clientOrigin, base = origin, bearer } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (from) headers.Origin = from;
    if (cookie) headers.Cookie = cookie;
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
    return fetch(base + path, { method, headers, body: JSON.stringify(body) });
  }
  function emailedToken(user, pathname) {
    const message = outbox.findLast(mail => mail.to === user.email);
    const link = new URL(message.text.match(/https?:\/\/\S+/)[0]);
    assert.equal(link.origin, clientOrigin);
    assert.equal(link.pathname, pathname);
    assert.equal(link.search, '');
    const token = new URLSearchParams(link.hash.slice(1)).get('token');
    assert.match(token, /^[a-zA-Z0-9_-]{43}$/);
    return token;
  }
  const login = (user, opts) => call('/auth/login', { email: user.email, password: user.password }, opts);
  async function registered() {
    const user = identity();
    assert.equal((await call('/auth/register', user)).status, 202);
    return user;
  }
  async function verified() {
    const user = await registered();
    const token = emailedToken(user, '/confirmar-correo');
    assert.equal((await call('/auth/confirm-email', { token })).status, 204);
    return user;
  }
  it('checks the exact origin before auth and club writes, including logout', async () => {
    for (const from of ['', 'http://localhost:51730', 'null']) {
      for (const path of ['/auth/login', '/auth/logout', '/club-write']) {
        assert.equal((await call(path, {}, { from })).status, 403);
      }
    }
    const allowed = await call('/club-write', {}, { from: adminOrigin });
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get('access-control-allow-origin'), adminOrigin);
    assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
  });
  it('keeps early auth responses non-cacheable for rejected origins and preflight', async () => {
    const forbidden = await call('/auth/logout', {}, { from: '' });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.headers.get('cache-control'), 'no-store');
    const preflight = await fetch(origin + '/auth/login', {
      method: 'OPTIONS', headers: { Origin: clientOrigin, 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('cache-control'), 'no-store');
  });
  it('returns a stable private response to malformed auth JSON and omits its fields from logs', async () => {
    const marker = 'fixture-' + randomUUID();
    const response = await fetch(origin + '/auth/login', {
      method: 'POST', headers: { Origin: clientOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: marker }).slice(0, -1),
    });
    assert.equal(response.status, 400);
    const text = await response.text();
    assert.ok(text === 'Revisá el formato JSON de la solicitud.', 'Return the stable parsing error');
    assert.ok(!text.includes(marker));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok(response.headers.get('x-request-id'));
    for (const filename of ['warn.log', 'error.log']) assert.ok(!(await readLog(filename)).includes(marker));
  });
  it('requires profile fields, preserves account and profile on duplicate, and withholds unverified access', async () => {
    const user = identity();
    assert.equal((await call('/auth/register', { ...user, firstName: undefined })).status, 400);
    assert.equal((await call('/auth/register', { ...user, age: [31] })).status, 400);
    for (const email of [user.email, user.email.toUpperCase()]) {
      const result = await call('/auth/register', { ...user, email });
      assert.equal(result.status, 202);
      assert.deepEqual(await result.json(), { requiresEmailConfirmation: true });
    }
    const { rows: [profile] } = await owner.query(
      'SELECT p.first_name, p.last_name, p.age, p.phone, p.username, a.password_hash FROM public.profiles p JOIN club_private.accounts a USING (id) WHERE a.email = $1', [user.email]
    );
    assert.equal(profile.username, user.email);
    assert.deepEqual([profile.first_name, profile.last_name, profile.age, profile.phone], ['Ana', 'Prueba', 31, '1123456789']);
    assert.doesNotMatch(profile.password_hash, /PruebaSecreta/);
    assert.match(profile.password_hash, /^scrypt\$/);
    assert.equal(outbox.filter(mail => mail.to === user.email).length, 1);
    assert.equal((await login(user)).status, 401);
  });
  it('rotates confirmation on resend and atomically consumes it once', async () => {
    const user = await registered();
    const old = emailedToken(user, '/confirmar-correo');
    for (const email of [user.email, identity().email]) {
      assert.equal((await call('/auth/resend-confirmation', { email })).status, 202);
    }
    assert.equal((await call('/auth/confirm-email', { token: old })).status, 400);
    const token = emailedToken(user, '/confirmar-correo');
    const result = await Promise.all([1, 2].map(() => call('/auth/confirm-email', { token })));
    assert.deepEqual(result.map(r => r.status).sort(), [204, 400]);
  });
  it('issues a host-only session, rotates on login, rejects a legacy bearer, expires and closes sessions', async () => {
    const user = await verified();
    assert.equal((await login({ ...user, password: newPassword })).status, 401);
    assert.equal((await call('/auth/session', undefined, { bearer: 'fixture-member-token' })).status, 401);
    const first = await login(user);
    assert.equal(first.status, 200);
    const { rows: [account] } = await owner.query('SELECT id, email FROM club_private.accounts WHERE email = $1', [user.email]);
    assert.deepEqual(await first.json(), { user: account });
    const header = first.headers.get('set-cookie');
    for (const flag of [/HttpOnly/i, /SameSite=Lax/i, /Path=\//]) assert.match(header, flag);
    assert.doesNotMatch(header, /Domain=|Secure/i);
    const cookie = cookieValue(first);
    assert.deepEqual(await (await call('/auth/session', undefined, { cookie })).json(), { user: account });
    const second = cookieValue(await login(user, { cookie }));
    assert.notEqual(second, cookie);
    assert.equal((await call('/auth/session', undefined, { cookie })).status, 401);
    await owner.query("UPDATE club_private.sessions SET expires_at = now() - interval '1 second' WHERE account_id = $1", [account.id]);
    assert.equal((await call('/auth/session', undefined, { cookie: second })).status, 401);
    const third = cookieValue(await login(user));
    const logout = await call('/auth/logout', {}, { cookie: third });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get('set-cookie'), /expires=/i);
    assert.equal((await call('/auth/session', undefined, { cookie: third })).status, 401);
  });
  it('preserves the replacement session when a stale browser account submits a change', async () => {
    const first = await verified();
    const second = await verified();
    const previous = await login(first);
    const replacement = await login(second, { cookie: cookieValue(previous) });
    const expected = (await previous.json()).user.id;
    const headers = { 'X-Expected-User-Id': expected, Cookie: cookieValue(replacement), Origin: clientOrigin, 'Content-Type': 'application/json' };
    const changed = await fetch(origin + '/auth/password', {
      method: 'PUT', headers, body: JSON.stringify({ currentPassword: password, password: newPassword }),
    });
    assert.equal(changed.status, 412);
    const logout = await fetch(origin + '/auth/logout', { method: 'POST', headers });
    assert.equal(logout.status, 412);
    assert.equal(logout.headers.get('set-cookie'), null);
    assert.equal((await call('/auth/session', undefined, { cookie: cookieValue(replacement) })).status, 200);
  });

  it('includes the requested client destination on registration, resend and recovery mail', async () => {
    const account = identity();
    const club = '/clubes/club-invitacion/login';
    const lastLink = () => new URL(outbox.findLast(item => item.to === account.email).text.match(/https?:\/\/\S+/)[0]);
    assert.equal((await call('/auth/register', { ...account, returnTo: club })).status, 202);
    assert.equal(lastLink().searchParams.get('returnTo'), club);
    assert.equal((await call('/auth/resend-confirmation', { email: account.email, returnTo: '/contratar' })).status, 202);
    const confirm = lastLink();
    assert.equal(confirm.origin, clientOrigin);
    assert.equal(confirm.pathname, '/confirmar-correo');
    assert.equal(confirm.searchParams.get('returnTo'), '/contratar');
    const token = new URLSearchParams(confirm.hash.slice(1)).get('token');
    assert.equal((await call('/auth/confirm-email', { token })).status, 204);
    assert.equal((await call('/auth/password/forgot', { email: account.email, returnTo: club })).status, 202);
    assert.equal(lastLink().pathname, '/restablecer-clave');
    assert.equal(lastLink().searchParams.get('returnTo'), club);
    const sent = outbox.length;
    for (const route of ['/auth/register','/auth/resend-confirmation','/auth/password/forgot']) {
      for (const returnTo of ['https://outside.example.test','//outside.example.test','/clubes/../login','/clubes/' + 'a'.repeat(64) + '/login']) {
        assert.equal((await call(route, { ...account, returnTo })).status, 400);
      }
    }
    assert.equal(outbox.length, sent);
  });

  it('resets the email account while preserving a different account in the browser', async () => {
    const account = await verified();
    const other = await verified();
    const accountCookie = cookieValue(await login(account));
    const otherCookie = cookieValue(await login(other));
    await call('/auth/password/forgot', { email: account.email });
    const token = emailedToken(account, '/restablecer-clave');
    const response = await call('/auth/password/reset', { token, password: newPassword }, { cookie: otherCookie });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal((await call('/auth/session', undefined, { cookie: accountCookie })).status, 401);
    const current = await call('/auth/session', undefined, { cookie: otherCookie });
    assert.equal((await current.json()).user.email, other.email);
  });

  it('returns the administrator to the requesting club after recovery on another browser', async () => {
    const user = await verified();
    const request = { email: user.email, clubSlug: 'club-invitacion' };
    assert.equal((await call('/auth/password/forgot', request, { from: adminOrigin })).status, 202);
    const lastLink = () => new URL(outbox.findLast(item => item.to === user.email).text.match(/https?:\/\/\S+/)[0]);
    assert.equal(lastLink().origin, adminOrigin);
    assert.equal(lastLink().pathname, '/clubes/club-invitacion/restablecer-clave');
    assert.match(lastLink().hash, /^#token=[A-Za-z0-9_-]{43}$/);
    assert.equal((await call('/auth/password/forgot', { ...request, clubSlug: '../outside' }, { from: adminOrigin })).status, 400);
    assert.equal((await call('/auth/password/forgot', request)).status, 202);
    assert.equal(lastLink().origin, clientOrigin);
    assert.equal(lastLink().pathname, '/restablecer-clave');
  });

  it('requires the current password and revokes sessions and pending resets on change', async () => {
    const user = await verified();
    const cookies = [cookieValue(await login(user)), cookieValue(await login(user))];
    const path = '/auth/password';
    const body = { currentPassword: user.password, password: newPassword };
    assert.equal((await call(path, body, { method: 'PUT' })).status, 401);
    assert.equal((await call(path, { ...body, currentPassword: newPassword }, { method: 'PUT', cookie: cookies[0] })).status, 401);
    assert.equal((await call('/auth/password/forgot', { email: user.email })).status, 202);
    const token = emailedToken(user, '/restablecer-clave');
    assert.equal((await call(path, body, { method: 'PUT', cookie: cookies[0] })).status, 204);
    for (const cookie of cookies) assert.equal((await call('/auth/session', undefined, { cookie })).status, 401);
    assert.equal((await call('/auth/password/reset', { token, password })).status, 400);
    assert.equal((await login(user)).status, 401);
    assert.equal((await login({ ...user, password: newPassword })).status, 200);
  });
  it('rejects expired reset links and permits exactly one concurrent reset while revoking all old logins', async () => {
    const user = await verified();
    const cookie = cookieValue(await login(user));
    for (const email of [user.email, identity().email]) {
      assert.equal((await call('/auth/password/forgot', { email })).status, 202);
    }
    const expired = emailedToken(user, '/restablecer-clave');
    await owner.query("UPDATE club_private.email_tokens SET expires_at = now() - interval '1 minute' WHERE digest = $1", [digest(expired)]);
    assert.equal((await call('/auth/password/reset', { token: expired, password: newPassword })).status, 400);
    await call('/auth/password/forgot', { email: user.email });
    const token = emailedToken(user, '/restablecer-clave');
    const [a, b, racingLogin] = await Promise.all([
      call('/auth/password/reset', { token, password: newPassword }),
      call('/auth/password/reset', { token, password: newPassword }),
      login(user),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [204, 400]);
    assert.ok([200, 401].includes(racingLogin.status));
    for (const old of [cookie, cookieValue(racingLogin)].filter(Boolean)) {
      assert.equal((await call('/auth/session', undefined, { cookie: old })).status, 401);
    }
    assert.equal((await login(user)).status, 401);
    assert.equal((await login({ ...user, password: newPassword })).status, 200);
  });
  it('marks cookies Secure for HTTPS frontends behind a TLS terminator', async () => {
    const user = await verified();
    const previous = options;
    options = { ...options, clientOrigin: 'https://socios.example.test', adminOrigin: undefined, secureCookies: true };
    let httpsServer;
    try {
      httpsServer = await start();
      const result = await login(user, { from: options.clientOrigin, base: 'http://127.0.0.1:' + httpsServer.address().port });
      assert.equal(result.status, 200);
      assert.match(result.headers.get('set-cookie'), /; Secure(?:;|$)/i);
    } finally {
      options = previous;
      if (httpsServer) await new Promise(resolve => httpsServer.close(resolve));
    }
  });
  it('compares credential versions on every session read and rejects a stale password proof at issuance', async () => {
    const user = await verified();
    const loginResponse = await login(user);
    const { user: { id } } = await loginResponse.json();
    const { rows: [previous] } = await owner.query(
      'UPDATE club_private.accounts SET credential_version = credential_version + 1 WHERE id = $1 RETURNING credential_version - 1 AS version', [id]
    );
    assert.equal((await call('/auth/session', undefined, { cookie: cookieValue(loginResponse) })).status, 401);
    const { rows: [result] } = await pool.query('SELECT club_private.open_session($1,$2,$3,NULL) AS opened',
      [id, previous.version, digest(randomUUID())]);
    assert.equal(result.opened, false);
  });
  it('keeps accepted responses and logs free of secrets after an SMTP delivery failure', async () => {
    const user = identity();
    const previous = options;
    const offset = (await readLog('warn.log')).length;
    options = { ...options, mailer: { async sendMail(message) {
      outbox.push(message);
      throw new Error(message.text + user.email + user.password);
    } } };
    let mailServer;
    try {
      mailServer = await start();
      const base = 'http://127.0.0.1:' + mailServer.address().port;
      const response = await call('/auth/register', user, { base });
      assert.equal(response.status, 202);
      assert.deepEqual(await response.json(), { requiresEmailConfirmation: true });
      const token = emailedToken(user, '/confirmar-correo');
      let entries = '';
      for (let i = 0; i < 100 && !entries.includes('confirm'); i++) {
        await delay(10);
        entries = (await readLog('warn.log')).slice(offset);
      }
      assert.match(entries, /confirm/);
      for (const secret of [token, user.email, user.password]) assert.ok(!entries.includes(secret));
    } finally {
      options = previous;
      if (mailServer) await new Promise(resolve => mailServer.close(resolve));
    }
  });
  it('enforces shared attempt limits across HTTP instances', async () => {
    const second = await start();
    try {
      const other = 'http://127.0.0.1:' + second.address().port;
      const user = identity();
      for (let i = 0; i < 10; i++) assert.equal((await login(user, { base: i % 2 ? origin : other })).status, 401);
      assert.equal((await login(user, { base: other })).status, 429);
    } finally {
      await new Promise(resolve => second.close(resolve));
    }
  });
});
