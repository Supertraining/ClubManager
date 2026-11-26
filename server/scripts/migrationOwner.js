export async function checkMigrationOwner(client) {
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
