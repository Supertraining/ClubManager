import { clubQuery } from '../../../core/dao/clubQuery.js';
import { CustomError } from '../../../utils/customError.Utils.js';

const catalog = `SELECT a.*, coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.display_order,c.id)
  FROM public.activity_categories c WHERE c.club_id=a.club_id AND c.activity_id=a.id),'[]') AS category
  FROM public.activities a WHERE a.club_id=$1`;

export default class ActivitiesDAO {
  getAll(clubId) {
    return clubQuery(clubId,null,catalog + ' ORDER BY a.name',[clubId]);
  }

  async getById(id, clubId, actorId) {
    const [activity] = await clubQuery(clubId,actorId,catalog + ' AND a.id=$2',[clubId,id]);
    return activity;
  }

  save(data, clubId, actorId) {
    return this.write(null,data,clubId,actorId);
  }

  async write(id, data, clubId, actorId) {
    const changes = { name: data.activity, description: data.description, image_url: data.img, image_alt: data.imgText, data_target: data.data_target };
    const categories = Array.isArray(data.category) ? data.category.map((category, displayOrder) => ({
      name: category.name, age_range: category.age_range, days: category.days,
      schedule: category.schedule, display_order: displayOrder,
    })) : null;
    const [activity] = await clubQuery(clubId, actorId, 'SELECT * FROM public.save_club_activity($1::uuid,$2::uuid,$3::jsonb,$4::jsonb)',
      [clubId, id, changes, categories === null ? null : JSON.stringify(categories)]);
    return activity;
  }

  async update(id, data, clubId, actorId) {
    await this.write(id,data,clubId,actorId);
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async delete(id, clubId, actorId) {
    const rows = await clubQuery(clubId, actorId, 'DELETE FROM public.activities WHERE id=$1 AND club_id=$2 RETURNING id', [id,clubId]);
    if (!rows.length) throw CustomError.notFound('Actividad no encontrada.');
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async deleteAll(clubId, actorId) {
    const [row] = await clubQuery(clubId,actorId,`WITH removed AS (DELETE FROM public.activities WHERE club_id=$1 RETURNING id)
      SELECT count(*)::int AS count FROM removed`, [clubId]);
    return { deletedCount: row.count };
  }

  static getInstance() { return this.instance ??= new ActivitiesDAO(); }
}
