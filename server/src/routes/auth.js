import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { CustomError } from '../utils/customError.Utils.js';
import { guardLogoutIdentity, requireSession } from '../middlewares/session.js';
import { authController } from '../modules/auth/controllers/auth.js';

const field = (name, max) => body(name).isString().bail().trim().isLength({ min: 1, max }).not().contains('\0');
const email = () => field('email', 254).bail().isEmail().customSanitizer(value => value.toLowerCase());
const password = name => body(name).isString().bail().isLength({ min: 1, max: 256 });
const newPassword = () => password('password').bail().isLength({ min: 8 }).matches(/[A-Z]/).matches(/[0-9]/);
const maxClubLoginPath = '/clubes/'.length + 63 + '/login'.length;
const clientReturn = () => body('returnTo').optional().isString().bail().isLength({ max: maxClubLoginPath })
  .matches(/^\/(?:login|contratar|clubes\/[a-z0-9]+(?:-[a-z0-9]+)*\/login)$/);
const token = () => body('token').isString().bail().matches(/^[A-Za-z0-9_-]{43}$/);
const check = (req, _res, next) => {
  const [error] = validationResult(req).array({ onlyFirstError: true });
  if (error) return next(CustomError.badRequest('Revisá el campo ' + error.path + ' y volvé a intentarlo.'));
  next();
};
const handle = action => (req, res, next) => Promise.resolve(action(req, res)).catch(next);

export function createAuthRouter(service) {
  const router = Router();
  const c = authController(service);
  const limit = (action, useEmail = true) => (req, _res, next) => {
    const address = useEmail ? req.user?.email ?? req.body.email : undefined;
    service.limit(action, req.ip, address).then(() => next(), next);
  };
  router.post('/register', email(), newPassword(), field('firstName', 80), field('lastName', 80),
    body('age').custom(value => ['number', 'string'].includes(typeof value)).bail().isInt({ min: 12, max: 99 }).toInt(),
    field('phone', 40), clientReturn(), check, limit('register'), handle(c.register));
  router.post('/resend-confirmation', email(), clientReturn(), check, limit('resend'), handle(c.resend));
  router.post('/confirm-email', token(), check, limit('confirm', false), handle(c.confirm));
  router.post('/login', email(), password('password'), check, limit('login'), handle(c.login));
  router.get('/session', requireSession, c.session);
  router.post('/logout', guardLogoutIdentity, handle(c.logout));
  router.put('/password', requireSession, password('currentPassword'), newPassword(), check,
    limit('change'), handle(c.change));
  router.post('/password/forgot', email(), clientReturn(),
    body('clubSlug').optional().isString().bail().isLength({ max: 63 }).matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), check, limit('forgot'), handle(c.forgot));
  router.post('/password/reset', token(), newPassword(), check, limit('reset', false), handle(c.reset));
  return router;
}
