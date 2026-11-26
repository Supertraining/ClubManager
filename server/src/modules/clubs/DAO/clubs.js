import { clubQuery } from '../../../core/dao/clubQuery.js';

export async function findClub(slug) {
  const [club] = await clubQuery(null, null, 'SELECT * FROM club_private.resolve_club($1::text)', [slug]);
  return club ?? null;
}

export async function findMembership(clubId, userId) {
  const [membership] = await clubQuery(clubId, userId,
    "SELECT role,status FROM public.club_memberships WHERE club_id=$1 AND user_id=$2 AND status='active'", [clubId, userId]);
  return membership ?? null;
}

export async function updateClub(clubId, settings, actorId) {
  const [club] = await clubQuery(clubId, actorId, `
    UPDATE public.clubs SET name=coalesce($2::jsonb->>'name',name), signup_mode=coalesce($2::jsonb->>'signup_mode',signup_mode),
      contact=coalesce($2::jsonb->'contact',contact),
      logo_url=CASE WHEN $2::jsonb ? 'logo_url' THEN $2::jsonb->>'logo_url' ELSE logo_url END,
      cover_image_url=CASE WHEN $2::jsonb ? 'cover_image_url' THEN $2::jsonb->>'cover_image_url' ELSE cover_image_url END
    WHERE id=$1 RETURNING *`, [clubId, settings]);
  return club ?? null;
}

export async function enrollMember(clubId, actorId) {
  const [membership] = await clubQuery(clubId, actorId, 'SELECT public.join_club($1::uuid) AS role', [clubId]);
  return membership.role;
}

export function inviteMember(clubId, actorId, email) {
  return clubQuery(clubId, actorId, 'SELECT public.invite_club_member($1::uuid,$2::text)', [clubId,email]);
}

export function suspendMember(clubId, actorId, targetId) {
  return clubQuery(clubId, actorId, 'SELECT public.suspend_club_member($1::uuid,$2::uuid)', [clubId,targetId]);
}
