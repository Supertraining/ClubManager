import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { requirePostgresUrl } from '../src/config/postgresUrl.js';

const { Client, escapeLiteral } = pg;
const defaultDirectory = fileURLToPath(new URL('../db/migrations/', import.meta.url));

async function readMigrations(directory) {
  const names = (await readdir(directory)).filter(name => name.endsWith('.sql'));
  if (names.length === 0) throw new Error('No SQL migrations found.');

  const migrations = [];
  for (const filename of names) {
    const match = /^(\d{3,9})_[a-z][a-z0-9_]*\.sql$/.exec(filename);
    if (!match || Number(match[1]) === 0) throw new Error('Invalid migration filename: ' + filename);

    // Hash the same SQL in Windows checkouts and Linux builds.
    const sql = (await readFile(join(directory, filename), 'utf8')).replaceAll('\r\n', '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    migrations.push({ version: Number(match[1]), filename, sql, checksum });
  }
  migrations.sort((first, second) => first.version - second.version);
  for (const [index, migration] of migrations.entries()) {
    if (index > 0 && migration.version === migrations[index - 1].version) {
      throw new Error('Duplicate migration version: ' + migration.version);
    }
  }
  return migrations;
}

async function checkMigrationOwner(client) {
  const { rows: [database] } = await client.query(
    `SELECT current_user = 'clubmanager_migrator'
              AND current_user = session_user
              AND datdba = (SELECT oid FROM pg_roles WHERE rolname = current_user) AS migration_owner
     FROM pg_database WHERE datname = current_database()`,
  );
  if (!database.migration_owner) {
    throw new Error('DATABASE_MIGRATION_URL must connect as clubmanager_migrator, the database owner.');
  }
}

async function readHistory(client) {
  // The session lock covers bootstrap and all per-file transactions.
  await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', ['clubmanager.schema_migrations']);
  await client.query(`
    CREATE SCHEMA IF NOT EXISTS club_private;
    CREATE TABLE IF NOT EXISTS club_private.schema_migrations (
      version integer PRIMARY KEY,
      filename text NOT NULL,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  const { rows } = await client.query(
    'SELECT version, filename, checksum FROM club_private.schema_migrations ORDER BY version',
  );
  return rows;
}

function checkHistory(history, migrations) {
  for (const [index, applied] of history.entries()) {
    const migration = migrations[index];
    if (migration?.version !== applied.version || migration.filename !== applied.filename) {
      throw new Error('Migration history differs at ' + applied.filename + '.');
    }
    if (migration.checksum !== applied.checksum) {
      throw new Error('Migration checksum mismatch for ' + applied.filename + '.');
    }
  }
}

async function applyMigration(client, migration) {
  await client.query('BEGIN');
  try {
    // Execute the whole file inside SPI so PostgreSQL rejects transaction control.
    // The SQL file can contain PL/pgSQL bodies and other quoted statements.
    const block = 'BEGIN EXECUTE ' + escapeLiteral(migration.sql) + '; END;';
    await client.query('DO LANGUAGE plpgsql ' + escapeLiteral(block));
    await client.query(
      'INSERT INTO club_private.schema_migrations (version, filename, checksum) VALUES ($1, $2, $3)',
      [migration.version, migration.filename, migration.checksum],
    );
    await client.query('COMMIT');
  } catch (error) {
    // The caller closes the connection, rolling back the open transaction.
    const description = 'Could not apply ' + migration.filename;
    throw Object.assign(new Error(description, { cause: error }), { code: error.code });
  }
}

export async function migrateDatabase({ connectionString, migrationsDirectory = defaultDirectory }) {
  requirePostgresUrl(connectionString, 'DATABASE_MIGRATION_URL');
  const migrations = await readMigrations(migrationsDirectory);
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await checkMigrationOwner(client);
    const history = await readHistory(client);
    checkHistory(history, migrations);
    const pending = migrations.slice(history.length);
    for (const migration of pending) {
      await applyMigration(client, migration);
    }
    return pending.map(migration => migration.filename);
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  try {
    const applied = await migrateDatabase({ connectionString: process.env.DATABASE_MIGRATION_URL });
    const message = applied.length ? 'Applied ' + applied.join(', ') + '.' : 'No pending migrations.';
    process.stdout.write(message + '\n');
  } catch (error) {
    const message = error.cause ? error.message + ' (PostgreSQL ' + error.code + ').' : error.code ?? error.message;
    process.stderr.write('Database migration failed. ' + message + '\n');
    process.exitCode = 1;
  }
}
