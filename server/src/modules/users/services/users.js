import { CustomError } from '../../../utils/customError.Utils.js';
import { suspendMember } from '../../clubs/DAO/clubs.js';

export default class UsersServices {
  constructor(userDAO) {
    this.repository = userDAO;
  }

  async getById(id, clubId, actorId) {
    const user = await this.repository.getByIdAsUser(id, clubId, actorId);
    if (!user) throw CustomError.notFound('Usuario no encontrado');
    return user;
  }

  async getAllUsers(clubId, actorId) {
    return this.repository.getAllAsAdmin(clubId, actorId);
  }

  async updateUser(id, data, clubId, actorId) {
    const updates = {};
    for (const [field, value] of Object.entries({
      first_name: data.first_name ?? data.nombre,
      last_name: data.last_name ?? data.apellido,
      phone: data.phone ?? data.telefono,
    })) {
      if (value === undefined) continue;
      if (typeof value !== 'string' || (field !== 'phone' && !value.trim()) || value.trim().length > 80) {
        throw CustomError.badRequest('Revisá el nombre, el apellido y el teléfono.');
      }
      updates[field] = value.trim();
    }
    const age = data.age ?? data.edad;
    if (age !== undefined) {
      if (!Number.isInteger(Number(age)) || Number(age) < 12 || Number(age) > 99) {
        throw CustomError.badRequest('Ingresá una edad entre 12 y 99 años.');
      }
      updates.age = Number(age);
    }
    if (Object.keys(updates).length === 0) {
      throw CustomError.badRequest('Nada para actualizar');
    }
    return this.repository.updateAsUser(id, updates, clubId, actorId);
  }

  async deleteById(id, clubId, actorId) {
    await suspendMember(clubId, actorId, id);
    return { deletedCount: 1 };
  }

  async getMyReservations(clubId, userId, actorId) {
    return this.repository.listMyReservations(clubId, userId, actorId);
  }

  async deleteMyReservation(reservationId, clubId, actorId) {
    return this.repository.deleteMyReservation(reservationId, clubId, actorId);
  }
}
