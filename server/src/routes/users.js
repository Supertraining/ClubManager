import { Router } from 'express';
import { validate } from '../middlewares/dataValidator.js';
import { IsAuthenticated } from '../middlewares/isAuthenticated.js';
import { IsAdmin } from '../middlewares/isAdmin.js';
import { requireMembership } from '../middlewares/clubContext.js';

const router = Router();

export default class UserRouter {
  constructor(userControllers) {
    this.controllers = userControllers;
  }

  start() {
    const legacyAuth = (req, res, next) => {
      const body = req.body ?? {};
      req.body = {
        email: body.email ?? body.username, password: body.password,
        firstName: body.firstName ?? body.nombre, lastName: body.lastName ?? body.apellido,
        age: body.age ?? body.edad, phone: body.phone ?? body.telefono,
        returnTo: body.returnTo ?? (req.baseUrl.startsWith('/clubs/') ? '/clubes/' + req.club.slug + '/login' : undefined),
      };
      return req.app.locals.authRouter(req, res, next);
    };
    router.post('/register', legacyAuth);
    router.post('/login', legacyAuth);

    router.use(IsAuthenticated.requireSession, requireMembership);

    router.get('/me', this.controllers.getByUserName);
    router.get('/user/:id/reserves', IsAdmin.requireAdmin, this.controllers.getMemberReserves);

    router.get(
      '/getAll',
      IsAdmin.requireAdmin,

      this.controllers.getAllUsers
    );

    router.get(
      '/user/:id',

      this.controllers.getById
    );

    router.delete(
      '/eliminar/:id',
      IsAdmin.requireAdmin,

      this.controllers.deleteById
    );

    router.put(
      '/reserves/delete',

      this.controllers.deleteReserveById
    );

    router.get(
      '/me/reserves',

      this.controllers.getMyReserves
    );

    router.delete(
      '/reserves/:reserveId',

      this.controllers.deleteReserveById
    );

    router.put(
      '/reserves/:username',

      validate.userReservation,

      this.controllers.updateUserReserves
    );

    router.put(
      '/update',

      IsAdmin.requireAdmin,

      this.controllers.updateUserPassword
    );

    router.put(
      '/update/:id',

      validate.userUpdate,

      this.controllers.updateUser
    );

    return router;
  }
}
