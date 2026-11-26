import { CustomError } from '../utils/customError.Utils.js';
import { tokenDigest } from '../modules/auth/services/auth.js';

const cookieName = 'clubmanager_session';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function readCookieDigest(req) {
  const cookies = (req.headers.cookie ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(cookieName + '='));
  if (cookies.length !== 1) return null;
  const token = cookies[0].slice(cookieName.length + 1);
  return tokenPattern.test(token) ? tokenDigest(token) : null;
}

export function setSessionCookie(req, res, token) {
  const options = { path: '/', sameSite: 'lax', httpOnly: true, secure: req.secure || req.app.locals.secureCookies };
  if (!token) return res.clearCookie(cookieName, options);
  return res.cookie(cookieName, token, { ...options, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

export function guardOrigin(origins) {
  const allowed = new Set(origins);
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || allowed.has(req.get('Origin'))) return next();
    next(CustomError.forbidden('Abrí la aplicación del club y volvé a intentarlo.'));
  };
}

export async function requireSession(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const digest = readCookieDigest(req);
    const user = digest && await req.app.locals.authDAO.session(digest);
    if (!user) throw CustomError.unauthorized('Iniciá sesión para continuar.');
    req.user = user;
    req.sessionDigest = digest;
    next();
  } catch (error) {
    next(error);
  }
}
