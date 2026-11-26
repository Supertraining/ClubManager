import axios from 'axios';
import { userStore } from '../stores';
import { clubApi, clubPath } from './clubRoute';

export const API_BASE = '/api';
export const authApi = axios.create({ baseURL: API_BASE + '/auth', withCredentials: true });

export async function readSession(signal) {
  try {
    const { data } = await authApi.get('/session', { signal });
    return data.user;
  } catch (error) {
    if (error.response?.status === 401) return null;
    throw error;
  }
}

let redirecting = false;
function navigateOnce(destination) {
  if (!redirecting) {
    redirecting = true;
    if (destination) location.replace(destination);
    else location.reload();
  }
}

function scopedApi(baseURL) {
  const api = axios.create({ baseURL, withCredentials: true });
  api.interceptors.request.use(config => {
    const state = userStore.getState();
    const id = state.user.user?.id;
    if (!id && !config.publicRead) throw new Error('Comprobá tu sesión antes de continuar.');
    config.headers['X-Expected-User-Id'] = id || 'guest';
    config.sessionVersion = state.sessionVersion;
    return config;
  }, error => { throw error; }, { synchronous: true });
  api.interceptors.response.use(response => {
    if (!response.config.publicRead && response.config.sessionVersion !== userStore.getState().sessionVersion) {
      throw new axios.CanceledError('Cambió la sesión.');
    }
    return response;
  }, error => {
    const state = userStore.getState();
    if (error.config?.sessionVersion === state.sessionVersion) {
      if (error.response?.status === 412) navigateOnce();
      if (error.response?.status === 401 && !error.config.checkPassword) {
        state.setSession(null);
        const destination = clubPath('/login');
        if (location.pathname !== destination && location.pathname.replace(/\/$/, '') !== '/contratar') navigateOnce(destination);
      }
    }
    return Promise.reject(error);
  });
  return api;
}

export const privateAuth = scopedApi(API_BASE + '/auth');
export const clubClient = scopedApi(clubApi(API_BASE));
export const billingClient = scopedApi(API_BASE + '/billing');
