import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Me } from '../types';

interface AuthState {
  accessToken: string | null;
  me: Me | null;
  setToken: (token: string) => void;
  setMe: (me: Me) => void;
  logout: () => void;
}

// The refresh token lives in an HttpOnly cookie; only the short-lived access token is kept here.
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      me: null,
      setToken: (accessToken) => set({ accessToken }),
      setMe: (me) => set({ me }),
      logout: () => set({ accessToken: null, me: null }),
    }),
    { name: 'bcs-admin-auth' }
  )
);

export const useMe = () => useAuthStore((s) => s.me);

export function canEdit(me: Me | null) {
  return me?.role === 'SUPER_ADMIN' || me?.role === 'ADMIN';
}
