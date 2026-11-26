import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import errorHandler from './middlewares/errorHandler.js';
import { verifyConfiguredPostgres, withDbContext } from './config/postgres.js';
import { nativeAuthConfig } from './config/config.js';
import { AuthDAO } from './modules/auth/DAO/auth.js';
import { AuthService } from './modules/auth/services/auth.js';
import { UserNotifications } from './modules/users/helpers/emailNotifications.helper.js';
import { guardOrigin } from './middlewares/session.js';
import { createAuthRouter } from './routes/auth.js';
import { Logger } from './utils/logger.js';

function browserOrigins({ clientOrigin, adminOrigin, secureCookies }) {
  if (adminOrigin && !clientOrigin) throw new Error('Configure the client origin for authentication email links.');
  const origins = [clientOrigin, adminOrigin].filter(Boolean);
  for (const value of origins) {
    const url = URL.parse(value);
    if (!url || url.origin !== value || !['http:', 'https:'].includes(url.protocol)
        || (secureCookies && url.protocol !== 'https:')) {
      throw new Error('Configure an exact HTTP frontend origin, using HTTPS in production.');
    }
  }
  return origins;
}

export function createApp({ router, auth = nativeAuthConfig }) {
  const app = express();
  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  }));
  const origins = browserOrigins(auth);
  app.locals.secureCookies = auth.secureCookies || origins.some(origin => origin.startsWith('https://'));
  app.locals.authDAO = new AuthDAO(auth.withDbContext ?? withDbContext);
  app.use(['/auth', '/users/login', '/users/register', '/clubs/:slug/users/login', '/clubs/:slug/users/register'], (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(cors({ origin: origins, credentials: true }));
  app.use(guardOrigin(origins));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  const service = new AuthService(app.locals.authDAO, new UserNotifications(auth.mailer), auth.clientOrigin);
  app.locals.authRouter = createAuthRouter(service);
  app.use('/auth', app.locals.authRouter);
  app.get('/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));
  app.use(router);
  app.use(errorHandler);
  return app;
}

export class Server {
  constructor(port, router) {
    this.port = port;
    this.app = createApp({ router });
  }

  async start() {
    await verifyConfiguredPostgres();
    this.app.listen(this.port, () => {
      Logger.level().info(`Server running at port ${this.port}`);
    });
  }
}
