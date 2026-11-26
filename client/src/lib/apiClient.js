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
function scopedApi(baseURL) {
  const api = axios.create({ baseURL, withCredentials: true });
  api.interceptors.request.use(config => {
    config.sessionVersion = userStore.getState().sessionVersion;
    return config;
  }, undefined, { synchronous: true });
  api.interceptors.response.use(undefined, error => {
    const state = userStore.getState();
    if (error.response?.status === 401 && error.config.sessionVersion === state.sessionVersion) {
      state.setIdentity(null);
      const destination = clubPath('/login');
      if (!redirecting && location.pathname !== destination && location.pathname.replace(/\/$/, '') !== '/contratar') {
        redirecting = true;
        location.replace(destination);
      }
    }
    return Promise.reject(error);
  });
  return api;
}

export const clubClient = scopedApi(clubApi(API_BASE));
export const billingClient = scopedApi(API_BASE + '/billing');
