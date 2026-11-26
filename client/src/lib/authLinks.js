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

// Only the local destination is remembered, so links can open in another tab.
export function rememberAuthReturn() {
  const path = location.pathname.replace(/\/$/, '') === '/contratar' ? '/contratar' : clubPath('/login');
  try { localStorage.setItem('native-auth-return', path); } catch { /* Storage is optional. */ }
}

export function authReturn() {
  let path;
  try { path = localStorage.getItem('native-auth-return'); } catch { /* Use the public club. */ }
  if (path === '/contratar') return path;
  return (/^\/clubes\/[a-z0-9-]+\/login$/.test(path) ? path : '/login') + '?next=/register';
}

export const passwordRules = {
  minLength: 8, maxLength: 256, pattern: '(?=.*[A-Z])(?=.*[0-9]).{8,256}',
  title: 'Usá al menos 8 caracteres, una mayúscula y un número.',
};
