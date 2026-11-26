import pg from 'pg';
import { databaseUrl } from './config.js';
import { requirePostgresUrl } from './postgresUrl.js';
import { Logger } from '../utils/logger.js';

const { Pool } = pg;
const logger = Logger.level();

async function checkRuntimeRole(client) {
  const { rows: [role] } = await client.query(
    `SELECT current_user = 'clubmanager_runtime' AND current_user = session_user AS runtime_login,
            NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication
            OR pg_has_role(oid, to_regrole('clubmanager_migrator'), 'MEMBER')
            OR has_database_privilege(current_user, current_database(), 'CREATE')) AS restricted
     FROM pg_roles WHERE rolname = current_user`,
  );
  if (!role.runtime_login || !role.restricted) {
    throw new Error('DATABASE_URL must use an unprivileged clubmanager_runtime login.');
  }
}

export function createPostgresPool(connectionString, { max = 10 } = {}) {
  const pool = new Pool({
    connectionString: requirePostgresUrl(connectionString, 'DATABASE_URL'),
    connectionTimeoutMillis: 5000,
    max,
    onConnect: checkRuntimeRole,
  });
  pool.on('error', error => {
    logger.error('Idle PostgreSQL connection failed', { code: error.code });
  });
  return pool;
}

export function createDbContext(pool) {
  return async ({ actorId = null, clubId = null }, operation) => {
    const client = await pool.connect();
    let discardConnection = false;
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT pg_catalog.set_config('clubmanager.actor_id', coalesce($1::uuid::text, ''), true),
                pg_catalog.set_config('clubmanager.request_club_id', coalesce($2::uuid::text, ''), true)`,
        [actorId, clubId],
      );
      const result = await operation(client);
      const { command } = await client.query('COMMIT');
      if (command !== 'COMMIT') throw new Error('PostgreSQL did not commit the operation.');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discardConnection = true;
      }
      throw error;
    } finally {
      client.release(discardConnection);
    }
  };
}

let configuredPool;
let runWithConfiguredDb;

function getConfiguredPool() {
  configuredPool ??= createPostgresPool(databaseUrl);
  return configuredPool;
}

export async function verifyConfiguredPostgres() {
  const pool = getConfiguredPool();
  try {
    await pool.query('SELECT club_private.actor_id(), club_private.request_club_id() FROM public.clubs LIMIT 0');
    await pool.query('SELECT * FROM public.billing_read(null::uuid)');
  } catch (error) {
    const code = error.code ? ' (' + error.code + ')' : '';
    throw new Error('DATABASE_URL could not connect as clubmanager_runtime' + code + '.');
  }
}

export async function withDbContext(context, operation) {
  runWithConfiguredDb ??= createDbContext(getConfiguredPool());
  return runWithConfiguredDb(context, operation);
}
