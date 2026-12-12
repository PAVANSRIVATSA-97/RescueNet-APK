import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as api from '@/lib/api';
import { clearOwnerSession, loadLastEmail, loadOwnerSession, saveLastEmail, saveOwnerSession, type OwnerSession } from '@/lib/storage';
import type { Incident, OwnerProfile } from '@/lib/types';

type Status = 'loading' | 'none' | 'ready';

interface OwnerValue {
  status: Status;
  profile: OwnerProfile | null;
  token: string | null;
  /** Emergency pins this owner created (from GET /api/users/profile/:id). */
  myIncidents: Incident[];
  /** Other people's emergencies this owner offered help on. */
  helpedIncidents: Incident[];
  /** Re-reads the profile and the owner's pins from the server. */
  refreshProfile: () => Promise<void>;
  /** Replaces one of the owner's pins with a newer copy from the server. */
  applyMyIncident: (incident: Incident) => void;
  /** Called by onboarding once the server created the profile. */
  completeOnboarding: (session: OwnerSession) => Promise<void>;
  /** Saves the biometrics choice on the server and on the device. */
  setBiometricsEnabled: (on: boolean) => Promise<void>;
  /** Removes the profile from this device (shows onboarding again). */
  signOut: () => Promise<void>;
  /** Logs out: stops this phone's pushes and opens the sign-in screen with the email filled in. */
  logOut: () => Promise<void>;
  /** Email of the profile last logged out on this phone; onboarding starts on "Sign in" when set. */
  lastEmail: string | null;
}

const OwnerContext = createContext<OwnerValue | null>(null);

export function OwnerProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [session, setSession] = useState<OwnerSession | null>(null);
  const [myIncidents, setMyIncidents] = useState<Incident[]>([]);
  const [helpedIncidents, setHelpedIncidents] = useState<Incident[]>([]);
  const [lastEmail, setLastEmail] = useState<string | null>(null);
  const sessionRef = useRef<OwnerSession | null>(null);

  const apply = useCallback(async (next: OwnerSession | null) => {
    if (next) {
      await Promise.all([saveOwnerSession(next), saveLastEmail(null)]);
      setLastEmail(null);
    }
    else await clearOwnerSession();
    sessionRef.current = next;
    setSession(next);
    setStatus(next ? 'ready' : 'none');
    if (!next) {
      setMyIncidents([]);
      setHelpedIncidents([]);
    }
  }, []);

  /** A 401 means the profile was set up again on another phone: sign this one out. */
  const sync = useCallback(
    async (s: OwnerSession) => {
      try {
        const { profile, incidents, helped } = await api.getProfile(s.profile.userId, s.token);
        if (sessionRef.current?.token !== s.token) return;
        setMyIncidents(incidents);
        setHelpedIncidents(helped);
        await apply({ profile, token: s.token });
      } catch (e) {
        if (e instanceof api.ApiError && e.status === 401 && sessionRef.current?.token === s.token) {
          await saveLastEmail(s.profile.email);
          setLastEmail(s.profile.email);
          await apply(null);
        }
      }
    },
    [apply],
  );

  useEffect(() => {
    Promise.all([loadOwnerSession(), loadLastEmail()]).then(([saved, email]) => {
      setLastEmail(saved ? null : email);
      sessionRef.current = saved;
      setSession(saved);
      setStatus(saved ? 'ready' : 'none');
      if (saved) sync(saved);
    });
  }, [sync]);

  const refreshProfile = useCallback(async () => {
    if (sessionRef.current) await sync(sessionRef.current);
  }, [sync]);

  const applyMyIncident = useCallback((incident: Incident) => {
    const swap = (list: Incident[]) => (list.some((p) => p.id === incident.id) ? list.map((p) => (p.id === incident.id ? incident : p)) : list);
    setMyIncidents(swap);
    setHelpedIncidents(swap);
  }, []);

  const completeOnboarding = useCallback(
    async (next: OwnerSession) => {
      await apply(next);
      sync(next);
    },
    [apply, sync],
  );

  const setBiometricsEnabled = useCallback(
    async (on: boolean) => {
      const s = sessionRef.current;
      if (!s) return;
      const profile = await api.setBiometrics(s.profile.userId, s.token, on);
      await apply({ profile, token: s.token });
    },
    [apply],
  );

  const signOut = useCallback(async () => {
    await saveLastEmail(null);
    setLastEmail(null);
    await apply(null);
  }, [apply]);

  const logOut = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    // Best effort: this phone should stop getting this profile's alerts. Offline is fine.
    api.registerDevice(s.token, { expoPushToken: null }).catch(() => {});
    await saveLastEmail(s.profile.email);
    setLastEmail(s.profile.email);
    await apply(null);
  }, [apply]);

  const value = useMemo<OwnerValue>(
    () => ({
      status,
      profile: session?.profile ?? null,
      token: session?.token ?? null,
      myIncidents,
      helpedIncidents,
      refreshProfile,
      applyMyIncident,
      completeOnboarding,
      setBiometricsEnabled,
      signOut,
      logOut,
      lastEmail,
    }),
    [status, session, myIncidents, helpedIncidents, refreshProfile, applyMyIncident, completeOnboarding, setBiometricsEnabled, signOut, logOut, lastEmail],
  );

  return <OwnerContext.Provider value={value}>{children}</OwnerContext.Provider>;
}

export function useOwner(): OwnerValue {
  const ctx = useContext(OwnerContext);
  if (!ctx) throw new Error('useOwner must be used inside OwnerProvider');
  return ctx;
}

/** True when the signed-in owner is the requester of this incident. */
export function isOwnPin(incident: Pick<Incident, 'userId' | 'requesterId'>, profile: OwnerProfile | null): boolean {
  return !!profile && (incident.requesterId ?? incident.userId) === profile.userId;
}
