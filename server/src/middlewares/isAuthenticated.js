import { requireSession, readCookieDigest } from './session.js';

export async function optionalSession(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const digest = readCookieDigest(req);
    if (digest) req.user = await req.app.locals.authDAO.session(digest);
    next();
  } catch (error) { next(error); }
}

export const IsAuthenticated = { requireSession };
