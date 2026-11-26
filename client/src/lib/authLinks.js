import { clubPath } from './clubRoute';

export const authPages = Object.freeze({
  '/confirmar-correo': 'confirm',
  '/reenviar-confirmacion': 'resend',
  '/recuperar-clave': 'forgot',
  '/restablecer-clave': 'reset',
});

export function authError(error, fallback) {
  const detail = error.response?.data;
  return typeof detail === 'string' && error.response.status < 500 ? detail : fallback;
}

const maxClubLoginPath = '/clubes/'.length + 63 + '/login'.length;

function allowedDestination(path) {
  if (path === '/contratar' || path === '/login') return path;
  if (path?.length <= maxClubLoginPath && /^\/clubes\/[a-z0-9]+(?:-[a-z0-9]+)*\/login$/.test(path)) return path;
  return '/login';
}

export function authDestination() {
  const path = location.pathname.replace(/\/$/, '');
  if (Object.hasOwn(authPages, path)) {
    return allowedDestination(new URLSearchParams(location.search).get('returnTo'));
  }
  return allowedDestination(path === '/contratar' ? path : clubPath('/login'));
}

export function authFormPath(path) {
  return path + '?' + new URLSearchParams({ returnTo: authDestination() });
}

export function authReturn() {
  const destination = authDestination();
  return destination === '/contratar' ? destination : destination + '?next=/register';
}

export const passwordRules = {
  minLength: 8, maxLength: 256, pattern: '(?=.*[A-Z])(?=.*[0-9]).{8,256}',
  title: 'Usá al menos 8 caracteres, una mayúscula y un número.',
};
