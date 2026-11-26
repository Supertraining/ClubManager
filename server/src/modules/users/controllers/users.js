export default class UsersController {

  constructor(userServices) {
    this.userServices = userServices;
  }

  getAllUsers = async (req, res, next) => {
    try {
      const users = await this.userServices.getAllUsers(req.club.id, req.user.id);
      res.json(users);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req, res, next) => {
    try {
      const user = await this.userServices.getById(req.params.id, req.club.id, req.user.id);
      res.json(user);
    } catch (error) {
      next(error);
    }
  };

  updateUser = async (req, res, next) => {
    try {
      const updated = await this.userServices.updateUser(req.params.id, req.body, req.club.id, req.user.id);
      res.json(updated);
    } catch (error) {
      next(error);
    }
  };

  updateUserPassword = (_req, res) => {
    res.status(410).json({ message: 'Cada socio puede cambiar su contraseña en Mi cuenta.' });
  };

  deleteById = async (req, res, next) => {
    try {
      const result = await this.userServices.deleteById(req.params.id, req.club.id, req.user.id);
      res.json(result);
    } catch (error) {
      next(error);
    }
  };

  getMyReserves = async (req, res, next) => {
    try {
      const list = await this.userServices.getMyReservations(req.club.id, req.user.id, req.user.id);
      res.json(list);
    } catch (error) {
      next(error);
    }
  };

  getMemberReserves = async (req, res, next) => {
    try {
      const { id } = req.params;
      await this.userServices.getById(id, req.club.id, req.user.id);
      res.json(await this.userServices.getMyReservations(req.club.id, id, req.user.id));
    } catch (error) {
      next(error);
    }
  };

  deleteReserveById = async (req, res, next) => {
    try {
      const result = await this.userServices.deleteMyReservation(
        req.params.reserveId ?? req.body.reserveId,
        req.club.id,
        req.user.id,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  };

  getByUserName = async (req, res, next) => {
    try {
      const id = req.user?.id;
      if (!id) throw Object.assign(new Error('No user in session'), { statusCode: 401 });
      const user = await this.userServices.getById(id, req.club.id, id);
      res.json(user);
    } catch (error) {
      next(error);
    }
  };

  updateUserReserves = async (_req, res) => {
    res.status(410).json({
      message: 'updateUserReserves ya no se usa. Usá PUT /courts/reserve para reservar.',
    });
  };
}
