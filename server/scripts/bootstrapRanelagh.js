import pg from 'pg';
import { requirePostgresUrl } from '../src/config/postgresUrl.js';
import { checkMigrationOwner } from './migrationOwner.js';

const publicContact = {
  address: 'Av. Dr. A. Sabin 1751, B1886 GBA',
  whatsapp: '+54 9 11 3838-6877',
  instagram: 'https://www.instagram.com/ranelagh.club/',
  facebook: 'https://www.facebook.com/profile.php?id=100064211970969',
};

function requestedAdmin(args) {
  if (!args.length) return null;
  const [flag, id] = args;
  if (args.length !== 2 || flag !== '--admin-id'
      || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Usage: npm run db:bootstrap:ranelagh -- [--admin-id <uuid>]');
  }
  return id;
}

async function assignFirstAdmin(client, clubId, userId) {
  const account = await client.query(`SELECT a.id FROM club_private.accounts a JOIN public.profiles p ON p.id=a.id
    WHERE a.id=$1 AND a.email_verified_at IS NOT NULL FOR SHARE OF a, p`, [userId]);
  if (!account.rowCount) throw new Error('Choose a verified account with a registered profile.');

  const other = await client.query(`SELECT 1 FROM public.club_memberships
    WHERE club_id=$1 AND role='admin' AND user_id<>$2 LIMIT 1`, [clubId, userId]);
  if (other.rowCount) throw new Error('Ranelagh already has another administrator.');

  const { rows: [membership] } = await client.query(`SELECT role,status FROM public.club_memberships
    WHERE club_id=$1 AND user_id=$2 FOR UPDATE`, [clubId, userId]);
  if (membership?.status === 'suspended') throw new Error('The selected membership is suspended.');
  if (membership?.role === 'admin') return;
  if (membership) {
    await client.query("UPDATE public.club_memberships SET role='admin' WHERE club_id=$1 AND user_id=$2", [clubId, userId]);
  } else {
    await client.query("INSERT INTO public.club_memberships(club_id,user_id,role) VALUES($1,$2,'admin')", [clubId, userId]);
  }
}

async function bootstrap(userId) {
  const connectionString = requirePostgresUrl(process.env.DATABASE_MIGRATION_URL, 'DATABASE_MIGRATION_URL');
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await checkMigrationOwner(client);
    await client.query('BEGIN');
    await client.query(`INSERT INTO public.clubs(slug,name,contact,signup_mode,published)
      VALUES('ranelagh','Club Ranelagh',$1,'open',true) ON CONFLICT (slug) DO NOTHING`, [publicContact]);
    // All bootstrap invocations serialize on this row before inspecting the memberships.
    const { rows: [club] } = await client.query("SELECT id FROM public.clubs WHERE slug='ranelagh' FOR UPDATE");
    if (userId) await assignFirstAdmin(client, club.id, userId);
    await client.query('COMMIT');
    return club.id;
  } finally {
    // Closing this dedicated connection rolls back any uncommitted work.
    await client.end();
  }
}

try {
  const clubId = await bootstrap(requestedAdmin(process.argv.slice(2)));
  process.stdout.write(clubId + '\n');
} catch (error) {
  process.stderr.write('Ranelagh bootstrap failed. ' + (error.code ?? error.message) + '\n');
  process.exitCode = 1;
}
