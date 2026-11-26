import { clubQuery, withClubDb } from '../../../core/dao/clubQuery.js';
import { CustomError } from '../../../utils/customError.Utils.js';

const memberRows = `SELECT p.*, m.role, (m.role='admin') AS "isAdmin",
  CASE WHEN p.id=$2 THEN p.first_name ELSE coalesce(m.member_first_name,p.first_name) END AS first_name,
  CASE WHEN p.id=$2 THEN p.last_name ELSE coalesce(m.member_last_name,p.last_name) END AS last_name,
  CASE WHEN p.id=$2 THEN p.age ELSE coalesce(m.member_age,p.age) END AS age,
  CASE WHEN p.id=$2 THEN p.phone ELSE coalesce(m.member_phone,p.phone) END AS phone
  FROM public.club_memberships m JOIN public.profiles p ON p.id=m.user_id
  WHERE m.club_id=$1 AND m.status='active'`;

export default class UsersDAO {
  async getByIdAsUser(id, clubId, actorId) {
    const [profile] = await clubQuery(clubId, actorId, memberRows + ' AND p.id=$3', [clubId, actorId, id]);
    return profile ?? null;
  }

  getAllAsAdmin(clubId, actorId) {
    return clubQuery(clubId, actorId, memberRows + ' ORDER BY p.id', [clubId, null]);
  }

  async updateAsUser(id, updates, clubId, actorId) {
    const query = id === actorId
      ? `UPDATE public.profiles SET first_name=coalesce($2::jsonb->>'first_name',first_name),
          last_name=coalesce($2->>'last_name',last_name), age=coalesce(($2->>'age')::smallint,age),
          phone=coalesce($2->>'phone',phone) WHERE id=$1 RETURNING id`
      : `UPDATE public.club_memberships SET member_first_name=coalesce($2::jsonb->>'first_name',member_first_name),
          member_last_name=coalesce($2->>'last_name',member_last_name), member_age=coalesce(($2->>'age')::smallint,member_age),
          member_phone=coalesce($2->>'phone',member_phone)
          WHERE user_id=$1 AND club_id=club_private.request_club_id() AND status='active' RETURNING user_id`;
    return withClubDb(clubId, actorId, async db => {
      const updated = await db.query(query, [id, updates]);
      if (!updated.rowCount) throw CustomError.notFound('Socio no encontrado.');
      const { rows: [profile] } = await db.query(memberRows + ' AND p.id=$3', [clubId, actorId, id]);
      if (!profile) throw CustomError.notFound('Socio no encontrado.');
      return profile;
    });
  }

  listMyReservations(clubId, memberId, actorId) {
    return clubQuery(clubId, actorId, `SELECT r.*, r.reservation_date::text AS reservation_date,
      CASE WHEN c.id IS NOT NULL THEN jsonb_build_object('name',c.name,'display_name',c.display_name) END AS court
      FROM public.reservations r LEFT JOIN public.courts c ON c.club_id=r.club_id AND c.id=r.court_id
      WHERE r.club_id=$1 AND r.user_id=$2 ORDER BY r.start_time DESC`, [clubId, memberId]);
  }

  async deleteMyReservation(id, clubId, actorId) {
    if (!id) throw CustomError.badRequest('Elegí una reserva para cancelar.');
    const rows = await clubQuery(clubId, actorId, 'DELETE FROM public.reservations WHERE id=$1 AND club_id=$2 RETURNING id', [id, clubId]);
    if (!rows.length) throw CustomError.notFound('Reserva no encontrada.');
    return { deletedCount: 1 };
  }

  static getInstance() {
    return this.instance ??= new UsersDAO();
  }
}
