import { requireSession, readCookieDigest } from './session.js';

export async function optionalSession(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const digest = readCookieDigest(req);
    if (digest) {
      const user = await req.app.locals.authDAO.session(digest);
      const expected = req.get('X-Expected-User-Id');
      if (expected === undefined || expected === user?.id) req.user = user;
    }
    next();
  } catch (error) { next(error); }
}

export const IsAuthenticated = { requireSession };
