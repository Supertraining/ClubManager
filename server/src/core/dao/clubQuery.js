import { withDbContext } from '../../config/postgres.js';
import { throwClubDbError } from '../../utils/clubDbError.js';

export async function withClubDb(clubId, actorId, operation) {
  try {
    return await withDbContext({ clubId, actorId }, operation);
  } catch (error) {
    throwClubDbError(error);
  }
}

export function clubQuery(clubId, actorId, sql, values = []) {
  return withClubDb(clubId, actorId, async db => (await db.query(sql, values)).rows);
}
