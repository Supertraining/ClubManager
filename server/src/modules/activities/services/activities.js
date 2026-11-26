import { CustomError } from "../../../utils/customError.Utils.js";

export default class ActivityServices {
  constructor(activityDAO) {
    this.repository = activityDAO;
  }

  save = async (activityData, clubId, actorId) => {
    return this.repository.save(activityData, clubId, actorId);
  };

  getAll = async (clubId) => {
    return this.repository.getAll(clubId);
  };

  getById = async (id, clubId, actorId) => {
    const activity = await this.repository.getById(id, clubId, actorId);
    if (!activity) throw CustomError.notFound(`Actividad ${id} no encontrada`);
    return activity;
  };

  update = async (id, data, clubId, actorId) => {
    const result = await this.repository.update(id, data, clubId, actorId);
    if (!result) throw CustomError.notFound(`Actividad ${id} no encontrada`);
    return result;
  };

  delete = async (id, clubId, actorId) => {
    return this.repository.delete(id, clubId, actorId);
  };

  deleteAll = async (clubId, actorId) => {
    return this.repository.deleteAll(clubId, actorId);
  };
}
