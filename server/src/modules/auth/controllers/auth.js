import { readCookieDigest, setSessionCookie } from '../../../middlewares/session.js';

export function authController(service) {
  return {
    async register(req, res) {
      await service.register(req.body);
      res.status(202).json({ requiresEmailConfirmation: true });
    },
    async resend(req, res) {
      await service.issueLink(req.body.email, 'confirm', { returnTo: req.body.returnTo });
      res.sendStatus(202);
    },
    async confirm(req, res) {
      await service.confirm(req.body.token);
      res.status(204).end();
    },
    async login(req, res) {
      const { user, token } = await service.login(req.body.email, req.body.password, readCookieDigest(req));
      setSessionCookie(req, res, token);
      res.json({ user });
    },
    session(req, res) {
      res.json({ user: req.user });
    },
    async logout(req, res) {
      await service.logout(readCookieDigest(req));
      setSessionCookie(req, res, null);
      res.status(204).end();
    },
    async change(req, res) {
      await service.changePassword(req.user, req.sessionDigest, req.body.currentPassword, req.body.password);
      setSessionCookie(req, res, null);
      res.status(204).end();
    },
    async forgot(req, res) {
      await service.issueLink(req.body.email, 'reset', {
        origin: req.get('Origin'), clubSlug: req.body.clubSlug, returnTo: req.body.returnTo,
      });
      res.sendStatus(202);
    },
    async reset(req, res) {
      // Reset revokes the token owner's sessions in PostgreSQL. The current cookie may belong to someone else.
      await service.reset(req.body.token, req.body.password);
      res.status(204).end();
    },
  };
}
