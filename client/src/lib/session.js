import { readSession } from './apiClient';
import { userStore } from '../stores';

// This signal carries no identity or credential. The cookie stays HttpOnly.
const signalKey = 'clubmanager-session-changed';
export function publishSessionChange() {
  try { localStorage.setItem(signalKey, crypto.randomUUID()); } catch { /* Focus also revalidates. */ }
}

export function changeIdentity(user) {
  userStore.getState().setSession(user);
  publishSessionChange();
}

export function watchSession() {
  let pending;
  async function refresh() {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const { sessionVersion } = userStore.getState();
    try {
      const identity = await readSession(request.signal);
      const state = userStore.getState();
      if (request.signal.aborted || sessionVersion !== state.sessionVersion) return;
      if (state.sessionStatus !== 'ready') state.setSession(identity);
      else if (state.user.user?.id !== identity?.id) location.reload();
    } catch {
      const state = userStore.getState();
      if (!request.signal.aborted && sessionVersion === state.sessionVersion) state.sessionUnavailable();
    }
  }
  const onStorage = event => { if (event.key === signalKey) location.reload(); };
  const onPageShow = event => { if (event.persisted) refresh(); };
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', refresh);
  window.addEventListener('pageshow', onPageShow);
  refresh();
  return () => {
    pending?.abort();
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('focus', refresh);
    window.removeEventListener('pageshow', onPageShow);
  };
}
