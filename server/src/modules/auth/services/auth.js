import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { CustomError } from '../../../utils/customError.Utils.js';

const scryptAsync = promisify(scrypt);
const cost = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const format = 'scrypt$v1$32768$8$3';
const dummySalt = randomBytes(16);
const dummyKey = Buffer.alloc(64);
const randomToken = () => randomBytes(32).toString('base64url');
export const tokenDigest = token => createHash('sha256').update(token).digest();

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64, cost);
  return [format, salt.toString('hex'), key.toString('hex')].join('$');
}

async function matchesPassword(password, stored) {
  const parts = /^scrypt\$v1\$32768\$8\$3\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(stored ?? '');
  const key = await scryptAsync(password, parts ? Buffer.from(parts[1], 'hex') : dummySalt, 64, cost);
  const matches = timingSafeEqual(key, parts ? Buffer.from(parts[2], 'hex') : dummyKey);
  return Boolean(parts && matches);
}

const invalidLogin = () => CustomError.unauthorized('Revisá el correo y la contraseña y confirmá tu correo antes de entrar.');
const invalidLink = () => CustomError.badRequest('El enlace venció o ya se usó. Solicitá uno nuevo.');

export class AuthService {
  constructor(dao, notifications, { clientOrigin, adminOrigin }) {
    this.dao = dao;
    this.notifications = notifications;
    this.clientOrigin = clientOrigin;
    this.adminOrigin = adminOrigin;
  }

  async limit(action, ip, email) {
    const ipAllowed = await this.dao.allowAttempt(tokenDigest(action + ':ip:' + ip), 100);
    if (!ipAllowed || (email && !await this.dao.allowAttempt(tokenDigest(action + ':email:' + email), 10))) {
      throw new CustomError(429, 'Alcanzaste el límite de intentos. Volvé a probar en 15 minutos.');
    }
  }

  sendLink(email, purpose, token, context) {
    const path = purpose === 'confirm' ? '/confirmar-correo' : '/restablecer-clave';
    const panel = purpose === 'reset' && this.adminOrigin && context?.origin === this.adminOrigin;
    const url = panel
      ? new URL((context.clubSlug ? '/clubes/' + context.clubSlug : '') + path, this.adminOrigin)
      : new URL(path, this.clientOrigin);
    if (!panel && context?.returnTo) url.searchParams.set('returnTo', context.returnTo);
    url.hash = new URLSearchParams({ token }).toString();
    // Delivery errors are logged without the recipient or link. Enumeration-sensitive
    // requests have the same HTTP result even when SMTP is slow or unavailable.
    this.notifications.sendAuthLink(email, purpose, url.href);
  }

  async register(profile) {
    const token = randomToken();
    const hash = await hashPassword(profile.password);
    if (await this.dao.register(profile, hash, tokenDigest(token))) {
      this.sendLink(profile.email, 'confirm', token, { returnTo: profile.returnTo });
    }
  }

  async issueLink(email, purpose, context) {
    const token = randomToken();
    if (await this.dao.issueToken(email, purpose, tokenDigest(token))) {
      this.sendLink(email, purpose, token, context);
    }
  }

  async confirm(token) {
    if (!await this.dao.consumeToken(tokenDigest(token), 'confirm')) throw invalidLink();
  }

  async login(email, password, previous) {
    const account = await this.dao.credential(email);
    if (!await matchesPassword(password, account?.password_hash)) throw invalidLogin();
    const token = randomToken();
    if (!await this.dao.openSession(account, tokenDigest(token), previous)) throw invalidLogin();
    return { token, user: { id: account.id, email: account.email } };
  }

  async logout(digest) {
    if (digest) await this.dao.closeSession(digest);
  }

  async changePassword(user, digest, currentPassword, newPassword) {
    const account = await this.dao.credential(user.email);
    if (!await matchesPassword(currentPassword, account?.password_hash)) throw invalidLogin();
    if (!await this.dao.changePassword(digest, account, await hashPassword(newPassword))) throw invalidLogin();
  }

  async reset(token, password) {
    if (!await this.dao.consumeToken(tokenDigest(token), 'reset', await hashPassword(password))) throw invalidLink();
  }
}
