import { CustomError } from "../../../utils/customError.Utils.js";

export default class EventServices {
  constructor(eventDAO) {
    this.EventDAO = eventDAO;
  }

  getAllEvents = async (clubId, actorId) => this.EventDAO.getAllEvents(clubId, actorId);

  getEventById = async (id, clubId, actorId) => {
    const event = await this.EventDAO.getEventById(id, clubId, actorId);
    if (!event) throw CustomError.notFound('Evento no encontrado.');
    return event;
  };

  insertEvent = async (data, clubId, actorId) => this.EventDAO.insertEvent(data, clubId, actorId);

  updateEvent = async (data, clubId, actorId) => {
    if (!data?.id) throw CustomError.badRequest('Falta el id del evento');
    const updated = await this.EventDAO.updateEvent(data, clubId, actorId);
    if (!updated) throw CustomError.notFound('Evento no encontrado.');
    return updated;
  };

  deleteEvent = async (id, clubId, actorId) => {
    const result = await this.EventDAO.deleteEvent(id, clubId, actorId);
    if (result.deletedCount === 0) throw CustomError.notFound('Evento no encontrado.');
    return result;
  };
}
