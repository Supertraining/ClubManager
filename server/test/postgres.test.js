import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Client } = pg;
const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_DATABASE_MIGRATION_URL;
const describePostgres = runtimeUrl || migrationUrl ? describe : describe.skip;
const actorId = '10000000-0000-4000-8000-000000000001';
const clubId = '90000000-0000-4000-8000-000000000001';
const readContext = [
  'SELECT pg_backend_pid() AS pid, club_private.actor_id() AS actor_id,',
  'club_private.request_club_id() AS club_id',
].join(' ');
const fixtureMigration = '999999_context_test.sql';
const listeningMessage = /Server running at port/;

async function startServer(databaseUrl) {
  const serverDirectory = fileURLToPath(new URL('..', import.meta.url));
  const env = { ...process.env, PORT: '0', NODE_ENV: 'test' };
  if (databaseUrl === undefined) delete env.DATABASE_URL;
  else env.DATABASE_URL = databaseUrl;

  const server = spawn(process.execPath, ['index.js'], { cwd: serverDirectory, env });
  let stdout = '';
  let stderr = '';
  server.stdout.setEncoding('utf8').on('data', chunk => {
    stdout += chunk;
    if (listeningMessage.test(stdout)) server.kill();
  });
  server.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });

  const startupTimeout = setTimeout(() => server.kill(), 8000);
  try {
    const [code] = await once(server, 'close');
    return { code, stdout, stderr };
  } finally {
    clearTimeout(startupTimeout);
  }
}

async function withMigrationFixture(operation) {
  const migrationsDirectory = await mkdtemp(join(tmpdir(), 'clubmanager-context-'));
  try {
    const source = fileURLToPath(new URL('../db/migrations/', import.meta.url));
    await cp(source, migrationsDirectory, { recursive: true });
    await operation({
      fixturePath: join(migrationsDirectory, fixtureMigration),
      connectionString: migrationUrl,
      migrationsDirectory,
    });
  } finally {
    await rm(migrationsDirectory, { recursive: true, force: true });
  }
}

function checkSyntheticUrls() {
  const urls = [runtimeUrl, migrationUrl].map(value => new URL(value));
  for (const { hostname, pathname, search } of urls) {
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(hostname), 'Use a loopback test database');
    assert.match(pathname, /^\/[\w]+_test$/, 'Use a separate database named *_test');
    assert.equal(search, '', 'Test URLs must name the database directly');
  }
  assert.equal(urls[0].host, urls[1].host);
  assert.equal(urls[0].pathname, urls[1].pathname);
}

describe('PostgreSQL configuration', () => {
  it('refuses to start without DATABASE_URL', async () => {
    const result = await startServer();
    assert.equal(result.code, 1);
    assert.doesNotMatch(result.stdout, listeningMessage);
    assert.match(result.stderr, /DATABASE_URL/);
  }).timeout(10000);

  it('exits before listening when DATABASE_URL is malformed', async () => {
    const result = await startServer('https://user:fixture-secret@example.test/database');
    assert.doesNotMatch(result.stdout, listeningMessage);
    assert.equal(result.code, 1, result.stderr);
    assert.match(result.stderr, /DATABASE_URL/);
    assert.doesNotMatch(result.stderr, /fixture-secret/);
  }).timeout(10000);

  it('rejects a malformed runtime URL without disclosing its value', async () => {
    const { createPostgresPool } = await import('../src/config/postgres.js');
    assert.throws(() => createPostgresPool('https://user:fixture-secret@example.test/database'), error => {
      assert.match(error.message, /DATABASE_URL/);
      assert.doesNotMatch(error.message, /fixture-secret/);
      return true;
    });
  });

  it('requires a separate, valid URL for migrations', async () => {
    const { migrateDatabase } = await import('../scripts/migrate.js');
    await assert.rejects(migrateDatabase({ connectionString: 'broken-fixture-secret' }), error => {
      assert.match(error.message, /DATABASE_MIGRATION_URL/);
      assert.doesNotMatch(error.message, /fixture-secret/);
      return true;
    });
  });
});

describePostgres('PostgreSQL context', function () {
  this.timeout(15000);
  let migrator;
  let runtime;

  before(async () => {
    checkSyntheticUrls();
    migrator = new Client({ connectionString: migrationUrl, connectionTimeoutMillis: 5000 });
    runtime = new Client({ connectionString: runtimeUrl, connectionTimeoutMillis: 5000 });
    await migrator.connect();
    await runtime.connect();
  });

  after(async () => {
    await migrator?.end();
    await runtime?.end();
  });

  it('uses PostgreSQL 18.7 and creates the identity schema', async () => {
    const { rows: [settings] } = await migrator.query('SHOW server_version_num');
    assert.equal(settings.server_version_num, '180007');
    const { rows: [schema] } = await migrator.query(
      "SELECT to_regclass('club_private.accounts') AS accounts"
    );
    assert.equal(schema.accounts, 'club_private.accounts', 'identity schema must be migrated');
  });

  it('enforces case-insensitive email uniqueness', async () => {
    const email = randomUUID() + '@example.test';
    await migrator.query('BEGIN');
    try {
      const insert = 'INSERT INTO club_private.accounts (email, password_hash) VALUES ($1, $2)';
      await migrator.query(insert, [email, 'fixture-hash']);
      await assert.rejects(migrator.query(insert, [email.toUpperCase(), 'fixture-hash']), { code: '23505' });
    } finally {
      await migrator.query('ROLLBACK');
    }
  });

  it('allows no account DDL or access to the migration ledger with the runtime login', async () => {
    const { rows: [role] } = await runtime.query(
      'SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user'
    );
    assert.equal(role.rolbypassrls, false);
    assert.equal(role.rolsuper, false);
    await assert.rejects(runtime.query(
      'ALTER TABLE club_private.accounts ADD COLUMN unexpected text'
    ), { code: '42501' });
    await assert.rejects(runtime.query('SELECT password_hash FROM club_private.accounts'), { code: '42501' });
    await assert.rejects(runtime.query('SELECT * FROM club_private.schema_migrations'), { code: '42501' });
    await assert.rejects(runtime.query('SET ROLE clubmanager_migrator'), { code: '42501' });
  });

  it('rejects the migrator login through the application pool', async () => {
    const { createPostgresPool } = await import('../src/config/postgres.js');
    const pool = createPostgresPool(migrationUrl, { max: 1 });
    try {
      await assert.rejects(pool.query('SELECT 1'), /DATABASE_URL.*clubmanager_runtime/);
    } finally {
      await pool.end();
    }
  });

  it('starts with a valid runtime login', async () => {
    const result = await startServer(runtimeUrl);
    assert.match(result.stdout, listeningMessage, result.stderr);
  });

  it('exits before listening with the migrator login', async () => {
    const result = await startServer(migrationUrl);
    assert.doesNotMatch(result.stdout, listeningMessage);
    assert.equal(result.code, 1, result.stderr);
    assert.match(result.stderr, /DATABASE_URL.*clubmanager_runtime/);
  });

  it('exits before listening when the runtime password is wrong', async () => {
    const url = new URL(runtimeUrl);
    url.password = 'invalid-fixture-secret';
    const result = await startServer(url.href);
    assert.doesNotMatch(result.stdout, listeningMessage);
    assert.equal(result.code, 1, result.stderr);
    assert.match(result.stderr, /DATABASE_URL.*28P01/);
    assert.doesNotMatch(result.stderr, /invalid-fixture-secret/);
  });

  it('sets actor and club for one transaction and clears them on the same connection', async () => {
    const { createDbContext, createPostgresPool } = await import('../src/config/postgres.js');
    const pool = createPostgresPool(runtimeUrl, { max: 1 });
    const withDbContext = createDbContext(pool);
    try {
      const { rows: [inContext] } = await withDbContext({ actorId, clubId }, client => client.query(readContext));
      assert.equal(inContext.actor_id, actorId);
      assert.equal(inContext.club_id, clubId);
      const { rows: [afterCommit] } = await pool.query(readContext);
      assert.deepEqual(afterCommit, { pid: inContext.pid, actor_id: null, club_id: null });
      const { rows: [clubOnly] } = await withDbContext(
        { actorId: null, clubId }, client => client.query(readContext)
      );
      assert.deepEqual(clubOnly, { pid: inContext.pid, actor_id: null, club_id: clubId });
    } finally {
      await pool.end();
    }
  });

  it('rolls back writes when the operation throws and releases the connection', async () => {
    const { createDbContext, createPostgresPool } = await import('../src/config/postgres.js');
    const pool = createPostgresPool(runtimeUrl, { max: 1 });
    const withDbContext = createDbContext(pool);
    try {
      await migrator.query('CREATE TABLE club_private.postgres_context_test (marker uuid)');
      await migrator.query('GRANT SELECT, INSERT ON club_private.postgres_context_test TO clubmanager_runtime');
      await assert.rejects(withDbContext({ actorId, clubId }, async client => {
        await client.query('INSERT INTO club_private.postgres_context_test VALUES ($1)', [actorId]);
        throw new Error('Abort context test');
      }), /Abort context test/);
      const { rows: [context] } = await pool.query(readContext);
      assert.equal(context.actor_id, null);
      assert.equal(context.club_id, null);
      const { rows } = await pool.query('SELECT marker FROM club_private.postgres_context_test');
      assert.deepEqual(rows, []);
    } finally {
      await pool.end();
      await migrator.query('DROP TABLE IF EXISTS club_private.postgres_context_test');
    }
  });

  it('installs a pending migration once across concurrent and repeated runs', async () => {
    const { migrateDatabase } = await import('../scripts/migrate.js');
    try {
      await withMigrationFixture(async options => {
        await writeFile(options.fixturePath, [
          'CREATE TABLE club_private.postgres_migration_test (marker text);',
          "INSERT INTO club_private.postgres_migration_test VALUES ('synthetic');",
          'SELECT pg_sleep(0.2);',
        ].join('\n'));
        const installs = await Promise.allSettled([migrateDatabase(options), migrateDatabase(options)]);
        assert.deepEqual(installs.map(result => result.status), ['fulfilled', 'fulfilled']);
        assert.deepEqual(installs.flatMap(result => result.value), [fixtureMigration]);
        assert.deepEqual(await migrateDatabase(options), []);
        const { rows } = await migrator.query('SELECT marker FROM club_private.postgres_migration_test');
        assert.deepEqual(rows, [{ marker: 'synthetic' }]);
      });
    } finally {
      await migrator.query('DROP TABLE IF EXISTS club_private.postgres_migration_test');
      await migrator.query('DELETE FROM club_private.schema_migrations WHERE version = 999999');
    }
  });

  it('rejects edits to an applied migration', async () => {
    const { migrateDatabase } = await import('../scripts/migrate.js');
    try {
      await withMigrationFixture(async options => {
        await writeFile(options.fixturePath, 'SELECT 1;');
        assert.deepEqual(await migrateDatabase(options), [fixtureMigration]);
        await writeFile(options.fixturePath, 'SELECT 2;');
        await assert.rejects(migrateDatabase(options), /checksum|checksum mismatch/i);
      });
    } finally {
      await migrator.query('DELETE FROM club_private.schema_migrations WHERE version = 999999');
    }
  });

  it('keeps the schema and ledger unchanged when a migration statement fails', async () => {
    const { migrateDatabase } = await import('../scripts/migrate.js');
    await withMigrationFixture(async options => {
      await writeFile(options.fixturePath, [
        'CREATE TABLE club_private.postgres_migration_test (marker text);',
        'SELECT 1 / 0;',
      ].join('\n'));
      await assert.rejects(migrateDatabase(options), { code: '22012' });
      const { rows } = await migrator.query(
        "SELECT to_regclass('club_private.postgres_migration_test') AS fixture_table"
      );
      assert.deepEqual(rows, [{ fixture_table: null }]);
      const applied = await migrator.query('SELECT version FROM club_private.schema_migrations WHERE version = 999999');
      assert.equal(applied.rowCount, 0);
    });
  });

  for (const command of ['COMMIT', 'ROLLBACK']) {
    it('rejects migration ' + command + ' without changing the schema or ledger', async () => {
      const { migrateDatabase } = await import('../scripts/migrate.js');
      try {
        await withMigrationFixture(async options => {
          await writeFile(options.fixturePath, [
            'CREATE TABLE club_private.postgres_migration_test (marker text);',
            command + ';',
          ].join('\n'));
          const [migration] = await Promise.allSettled([migrateDatabase(options)]);
          const { rows: [state] } = await migrator.query(
            `SELECT to_regclass('club_private.postgres_migration_test') AS fixture_table,
                    EXISTS (SELECT 1 FROM club_private.schema_migrations WHERE version = 999999) AS applied`,
          );
          assert.deepEqual(state, { fixture_table: null, applied: false });
          assert.equal(migration.status, 'rejected');
          assert.equal(migration.reason.code, '0A000');
        });
      } finally {
        await migrator.query('DROP TABLE IF EXISTS club_private.postgres_migration_test');
        await migrator.query('DELETE FROM club_private.schema_migrations WHERE version = 999999');
      }
    });
  }
});
