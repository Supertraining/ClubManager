import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';

const run = promisify(execFile);
const ownerUrl = process.env.TEST_DATABASE_MIGRATION_URL;
const suite = ownerUrl || process.env.TEST_DATABASE_URL ? describe : describe.skip;
const script = fileURLToPath(new URL('../scripts/bootstrapRanelagh.js', import.meta.url));

suite('Ranelagh bootstrap', function () {
  this.timeout(15000);
  let owner, clubId;
  const accounts = [];

  async function bootstrap(args = [], connectionString = ownerUrl) {
    const { stdout } = await run(process.execPath, [script, ...args], {
      env: { ...process.env, DATABASE_MIGRATION_URL: connectionString },
    });
    const id = stdout.trim();
    assert.match(id, /^[a-f0-9-]{36}$/);
    clubId = id;
    return id;
  }

  async function account(verified) {
    const id = randomUUID();
    const email = id + '@example.test';
    accounts.push(id);
    await owner.query(`INSERT INTO club_private.accounts(id,email,password_hash,email_verified_at)
      VALUES($1,$2,'fixture-only',CASE WHEN $3 THEN now() END)`, [id, email, verified]);
    await owner.query(`INSERT INTO public.profiles(id,email,username,first_name,last_name,age,phone)
      VALUES($1,$2,$2,'Socio','Prueba',30,'1100000000')`, [id, email]);
    return id;
  }

  async function waitingStatements(expected) {
    let statements = [];
    for (let i = 0; i < 100 && statements.length < expected; i++) {
      await delay(25);
      await owner.query('SELECT pg_stat_clear_snapshot()');
      const { rows } = await owner.query(`SELECT query FROM pg_stat_activity
        WHERE datname=current_database() AND usename=current_user AND wait_event_type='Lock'`);
      statements = rows.map(row => row.query);
    }
    assert.equal(statements.length, expected);
    return statements;
  }

  before(async () => {
    owner = new pg.Client({ connectionString: ownerUrl });
    await owner.connect(); // The root test hook requires matching isolated loopback *_test URLs.
  });
  beforeEach(async () => {
    assert.equal((await owner.query("SELECT id FROM public.clubs WHERE slug='ranelagh'")).rowCount, 0,
      'Run this suite on an isolated, empty test database.');
  });
  afterEach(async () => {
    await owner.query('DELETE FROM public.club_memberships WHERE user_id=ANY($1)', [accounts]);
    if (clubId) await owner.query('DELETE FROM public.clubs WHERE id=$1', [clubId]);
    await owner.query('DELETE FROM club_private.accounts WHERE id=ANY($1)', [accounts]);
    accounts.length = 0;
    clubId = undefined;
  });
  after(async () => { await owner?.end(); });

  it('starts with empty operational tables and creates just the published public card concurrently', async () => {
    const { rows: tables } = await owner.query(`SELECT schemaname, tablename FROM pg_tables
      WHERE schemaname IN ('public','club_private') AND tablename <> 'schema_migrations'`);
    async function nonempty() {
      const counts = [];
      for (const { schemaname, tablename } of tables) {
        const table = pg.escapeIdentifier(schemaname) + '.' + pg.escapeIdentifier(tablename);
        const { rows: [{ count }] } = await owner.query('SELECT count(*)::int FROM ' + table);
        if (count) counts.push([tablename, count]);
      }
      return counts;
    }
    assert.deepEqual(await nonempty(), []);
    const ids = await Promise.all([bootstrap(), bootstrap()]);
    assert.equal(ids[0], ids[1]);
    assert.deepEqual(await nonempty(), [['clubs', 1]]);
    const { rows: [card] } = await owner.query(`SELECT name,slug,contact,published,signup_mode,billing_required
      FROM public.clubs WHERE id=$1`, [clubId]);
    assert.deepEqual(card, {
      name: 'Club Ranelagh', slug: 'ranelagh', published: true, signup_mode: 'open', billing_required: false,
      contact: { address: 'Av. Dr. A. Sabin 1751, B1886 GBA', whatsapp: '+54 9 11 3838-6877',
        instagram: 'https://www.instagram.com/ranelagh.club/', facebook: 'https://www.facebook.com/profile.php?id=100064211970969' },
    });
  });

  it('preserves a customized card including its publication and signup settings', async () => {
    await bootstrap();
    await owner.query(`UPDATE public.clubs SET name='Editado',published=false,signup_mode='invitation',
      booking_enabled=false,contact='{}' WHERE id=$1`, [clubId]);
    const card = () => owner.query('SELECT * FROM public.clubs WHERE id=$1', [clubId]);
    const before = await card();
    assert.equal(await bootstrap(), before.rows[0].id);
    assert.deepEqual((await card()).rows, before.rows);
  });

  it('rejects invalid arguments, the runtime login and unverified or unknown accounts atomically', async () => {
    for (const args of [['--admin-id'], ['--admin-id','invalid'], ['--unknown']]) {
      await assert.rejects(bootstrap(args), error => /Usage:/.test(error.stderr));
    }
    await assert.rejects(bootstrap([], process.env.TEST_DATABASE_URL), error => /database owner/.test(error.stderr));
    for (const id of [randomUUID(), await account(false)]) {
      await assert.rejects(bootstrap(['--admin-id', id]), error => /verified account/.test(error.stderr));
    }
    assert.equal((await owner.query("SELECT id FROM public.clubs WHERE slug='ranelagh'")).rowCount, 0);
  });

  it('serializes different first administrators under a repeatable read session default and allows the winner to retry', async () => {
    await bootstrap();
    const ids = [await account(true), await account(true)];
    const repeatableReadUrl = new URL(ownerUrl);
    repeatableReadUrl.searchParams.set('options', '-c default_transaction_isolation=repeatable\\ read');
    await owner.query('BEGIN');
    let attempts, results;
    try {
      await owner.query('SELECT id FROM public.clubs WHERE id=$1 FOR UPDATE', [clubId]);
      attempts = Promise.allSettled(ids.map(id => bootstrap(['--admin-id', id], repeatableReadUrl.href)));
      // Release the fixture lock only after both CLI processes are contending.
      await waitingStatements(2);
    } finally {
      await owner.query('ROLLBACK');
      results = await attempts;
    }
    const winner = results.findIndex(result => result.status === 'fulfilled');
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.ok(winner >= 0);
    assert.match(results[1 - winner].reason.stderr, /another administrator/);
    await bootstrap(['--admin-id', ids[winner]]);
    const members = await owner.query('SELECT user_id,role,status FROM public.club_memberships WHERE club_id=$1', [clubId]);
    assert.deepEqual(members.rows, [{ user_id: ids[winner], role: 'admin', status: 'active' }]);
    await owner.query("UPDATE public.club_memberships SET status='suspended' WHERE club_id=$1", [clubId]);
    await assert.rejects(bootstrap(['--admin-id', ids[winner]]), error => /suspended/.test(error.stderr));
    await assert.rejects(bootstrap(['--admin-id', ids[1 - winner]]), error => /another administrator/.test(error.stderr));
  });

  it('promotes a member while their ordinary join commits without waiting on the parent club FK', async () => {
    await bootstrap();
    const id = await account(true);
    const joiner = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await joiner.connect();
    let promotion, result;
    try {
      await joiner.query('BEGIN');
      await joiner.query(`SELECT set_config('clubmanager.actor_id',$1,true),
        set_config('clubmanager.request_club_id',$2,true)`, [id, clubId]);
      const { rows: [member] } = await joiner.query('SELECT public.join_club($1) AS role', [clubId]);
      assert.equal(member.role, 'socio');
      promotion = Promise.allSettled([bootstrap(['--admin-id', id])]);
      const [blocked] = await waitingStatements(1);
      assert.match(blocked, /insert into public\.club_memberships/i);
      await joiner.query('COMMIT');
    } finally {
      await joiner.end(); // Roll back the pending join if an assertion failed.
      [result] = await (promotion ?? []);
    }
    assert.equal(result.status, 'fulfilled', result.reason?.message);
    const { rows } = await owner.query('SELECT role,status FROM public.club_memberships WHERE club_id=$1 AND user_id=$2', [clubId, id]);
    assert.deepEqual(rows, [{ role: 'admin', status: 'active' }]);
  });

  it('preserves a suspended membership committed while the initial assignment is waiting', async () => {
    await bootstrap();
    const id = await account(true);
    await owner.query('BEGIN');
    let promotion;
    try {
      await owner.query(`INSERT INTO public.club_memberships(club_id,user_id,status,member_first_name)
        VALUES($1,$2,'suspended','Guardado')`, [clubId, id]);
      promotion = assert.rejects(bootstrap(['--admin-id', id]), error => /suspended/.test(error.stderr));
      await waitingStatements(1);
      await owner.query('COMMIT');
    } catch (error) {
      await owner.query('ROLLBACK');
      throw error;
    } finally {
      await promotion;
    }
    const { rows } = await owner.query('SELECT role,status,member_first_name FROM public.club_memberships WHERE club_id=$1', [clubId]);
    assert.deepEqual(rows, [{ role: 'socio', status: 'suspended', member_first_name: 'Guardado' }]);
  });

  it('promotes an active member without changing their details and refuses a suspended member', async () => {
    await bootstrap();
    const id = await account(true);
    await owner.query(`INSERT INTO public.club_memberships(club_id,user_id,status,member_first_name)
      VALUES($1,$2,'suspended','Guardado')`, [clubId, id]);
    await assert.rejects(bootstrap(['--admin-id', id]), error => /suspended/.test(error.stderr));
    await owner.query("UPDATE public.club_memberships SET status='active' WHERE club_id=$1 AND user_id=$2", [clubId, id]);
    await bootstrap(['--admin-id', id]);
    const { rows } = await owner.query('SELECT role, member_first_name FROM public.club_memberships WHERE club_id=$1', [clubId]);
    assert.deepEqual(rows, [{ role: 'admin', member_first_name: 'Guardado' }]);
  });
});
