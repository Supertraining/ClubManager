import { create } from 'zustand';

export const userStore = create(set => ({
  user: { user: null },
  sessionVersion: 0,
  sessionStatus: 'loading',
  setSession: user => set(state => ({
    user: { user }, sessionStatus: 'ready', sessionVersion: state.sessionVersion + 1,
  })),
  sessionUnavailable: () => set(state => ({
    user: { user: null }, sessionStatus: 'error', sessionVersion: state.sessionVersion + 1,
  })),
  setProfile: profile => set(state => (
    state.user.user?.id === profile.id ? { user: { user: profile } } : state
  )),
}));
