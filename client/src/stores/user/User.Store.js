import { create } from 'zustand';

export const userStore = create(set => ({
  user: { user: null },
  sessionVersion: 0,
  setIdentity: user => set(state => ({
    user: { user },
    sessionVersion: state.sessionVersion + 1,
  })),
  setProfile: profile => set(state => (
    state.user.user?.id === profile.id ? { user: { user: profile } } : state
  )),
}));
