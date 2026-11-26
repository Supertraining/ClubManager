import { clubQuery } from '../../../core/dao/clubQuery.js';

export default class CourtsDAO {
  getAll(clubId) {
    return clubQuery(clubId, null, `SELECT c.id,c.name,c.sport,c.display_name,c.surface,c.duration_options_min,
      coalesce((SELECT jsonb_agg(jsonb_build_object('weekday',h.weekday,'open_min',h.open_min,'close_min',h.close_min)
        ORDER BY h.weekday) FROM public.court_schedules h WHERE h.club_id=c.club_id AND h.court_id=c.id),'[]') AS hours
      FROM public.courts c WHERE c.club_id=$1 AND c.active ORDER BY c.name`, [clubId]);
  }

  async save(clubId, slug, patch, actorId) {
    const [court] = await clubQuery(clubId, actorId, 'SELECT * FROM public.save_club_court($1::uuid,$2::text,$3::jsonb)',
      [clubId, slug, patch]);
    return court;
  }

  async deleteById(id, clubId, actorId) {
    const rows = await clubQuery(clubId, actorId, 'DELETE FROM public.courts WHERE club_id=$1 AND id=$2 RETURNING id', [clubId, id]);
    return { deletedCount: rows.length };
  }

  slots(clubId, slug, from, days, actorId, legacy) {
    const sql = legacy
      ? 'SELECT start_time,end_time,reservation_date::text,weekday,reservation_id,member_id,permanent,mine FROM public.club_court_slots($1::uuid,$2::text,$3::date,$4::int)'
      : 'SELECT * FROM public.club_court_availability($1::uuid,$2::text,$3::date,$4::int)';
    return clubQuery(clubId, actorId, sql, [clubId, slug, from, days]);
  }

  async book(clubId, reservation, actorId) {
    const { p_slug, p_date, p_start_min, p_duration_min, p_member_id, p_permanent } = reservation;
    const [slot] = await clubQuery(clubId, actorId, `SELECT to_jsonb(r) AS reservation FROM
      public.book_club_court($1::uuid,$2::text,$3::date,$4::int,$5::int,$6::uuid,$7::boolean) r`,
      [clubId, p_slug, p_date, p_start_min, p_duration_min, p_member_id, p_permanent]);
    return slot.reservation;
  }

  async deleteReservation(id, clubId, actorId) {
    const rows = await clubQuery(clubId, actorId, 'DELETE FROM public.reservations WHERE club_id=$1 AND id=$2 RETURNING id', [clubId, id]);
    return { deletedCount: rows.length };
  }

  async deleteOldReservations(clubId, actorId) {
    const [row] = await clubQuery(clubId, actorId, `WITH removed AS (
      DELETE FROM public.reservations WHERE club_id=$1 AND end_time<now() RETURNING id)
      SELECT count(*)::int AS count FROM removed`, [clubId]);
    return { deletedCount: row.count };
  }

  static getInstance() {
    return this.instance ??= new CourtsDAO();
  }
}
