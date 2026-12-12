import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import * as api from '@/lib/api';
import { distanceKm, toPoint } from '@/lib/geo';
import { getExpoPushToken } from '@/lib/notifications';
import { loadOutbox, saveOutbox, type OutboxItem } from '@/lib/storage';
import type { Incident, LatLng, NewIncident } from '@/lib/types';
import { useOwner } from './OwnerContext';

/** While the app is open, pins are re-read this often, so the two phones stay in step even without push. */
const POLL_MS = 30_000;
/** The phone's position is re-sent to the server after moving this far, or after REPORT_EVERY_MS. */
const REPORT_MOVE_KM = 0.25;
const REPORT_EVERY_MS = 10 * 60_000;

type LocationStatus = 'unknown' | 'granted' | 'denied';

interface AppValue {
  pins: Incident[];
  loading: boolean;
  error: string | null;
  lastUpdated: Date | null;
  /** Reloads the map/feed and the owner's own pins. */
  refresh: () => Promise<void>;
  /** Puts a server response into the lists right away (a resolved incident leaves the map). */
  applyIncident: (incident: Incident) => void;

  userLocation: LatLng | null;
  locationStatus: LocationStatus;
  requestLocation: () => Promise<LatLng | null>;

  /** Incident whose detail card is open on the Map tab. */
  selectedPinId: string | null;
  setSelectedPinId: (id: string | null) => void;
  /** Select a pin and ask the Map to fly to it (used by Alerts / Profile / Report). */
  focusPin: (id: string) => void;
  focusRequest: { id: string; at: number } | null;

  outbox: OutboxItem[];
  /** Sends a report; if the network is unreachable it is queued in the outbox. */
  submitReport: (incident: NewIncident) => Promise<{ sent: true; incident: Incident } | { sent: false; queued: boolean; error: string }>;
  flushOutbox: () => Promise<number>;
  discardOutboxItem: (localId: string) => void;
}

const AppContext = createContext<AppValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const { token, refreshProfile, applyMyIncident } = useOwner();
  const [pins, setPins] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [userLocation, setUserLocation] = useState<LatLng | null>(null);
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('unknown');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string; at: number } | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const outboxRef = useRef<OutboxItem[]>([]);
  const watchRef = useRef<Location.LocationSubscription | null>(null);

  const updateOutbox = useCallback((items: OutboxItem[]) => {
    outboxRef.current = items;
    setOutbox(items);
    saveOutbox(items);
  }, []);

  const loadPins = useCallback(
    () =>
      api
        .fetchIncidents()
        .then((data) => {
          setPins(data);
          setError(null);
          setLastUpdated(new Date());
        })
        .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load incidents'))
        .finally(() => setLoading(false)),
    [],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    await Promise.all([loadPins(), refreshProfile()]);
  }, [loadPins, refreshProfile]);

  const applyIncident = useCallback(
    (incident: Incident) => {
      setPins((list) => {
        const rest = list.filter((p) => p.id !== incident.id);
        return incident.status === 'resolved' ? rest : [incident, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      });
      applyMyIncident(incident);
    },
    [applyMyIncident],
  );

  // Quiet refresh while the app is in the foreground, and as soon as it comes back.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const quiet = () => {
      loadPins();
      refreshProfile();
    };
    const start = () => {
      timer ??= setInterval(quiet, POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        quiet();
        start();
      } else stop();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [loadPins, refreshProfile]);

  // Tell the server this phone's push token and position, so emergencies within 10 km reach it.
  const pushToken = useRef<Promise<string | null> | null>(null);
  const reported = useRef<{ owner: string; at: number; loc: LatLng | null; push: string | null } | null>(null);
  useEffect(() => {
    if (!token) return;
    const t = setTimeout(async () => {
      pushToken.current ??= getExpoPushToken();
      const push = await pushToken.current;
      const last = reported.current?.owner === token ? reported.current : null;
      const moved = !!userLocation && (!last?.loc || distanceKm(last.loc, userLocation) > REPORT_MOVE_KM);
      const due = !last || Date.now() - last.at > REPORT_EVERY_MS || last.push !== push;
      if ((!moved && !due) || (!push && !userLocation)) return;
      try {
        await api.registerDevice(token, {
          ...(push ? { expoPushToken: push } : {}),
          ...(userLocation ? { location: toPoint(userLocation) } : {}),
        });
        reported.current = { owner: token, at: Date.now(), loc: userLocation, push };
      } catch {
        /* retried on the next location change */
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [token, userLocation]);

  const focusPin = useCallback((id: string) => {
    setSelectedPinId(id);
    setFocusRequest({ id, at: Date.now() });
  }, []);

  const requestLocation = useCallback(async (): Promise<LatLng | null> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationStatus('denied');
        return null;
      }
      setLocationStatus('granted');
      const last = await Location.getLastKnownPositionAsync();
      if (last) setUserLocation({ latitude: last.coords.latitude, longitude: last.coords.longitude });
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const here = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      setUserLocation(here);
      if (!watchRef.current) {
        watchRef.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, distanceInterval: 25 },
          (p) => setUserLocation({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
        );
      }
      return here;
    } catch {
      return null;
    }
  }, []);

  const submitReport = useCallback<AppValue['submitReport']>(
    async (incident) => {
      if (!token) return { sent: false, queued: false, error: 'Set up your owner profile first.' };
      try {
        const saved = await api.createIncident(token, incident);
        refresh();
        return { sent: true, incident: saved };
      } catch (e) {
        const err = e instanceof api.ApiError ? e : new api.ApiError(String(e));
        if (err.offline) {
          updateOutbox([
            ...outboxRef.current,
            { localId: `${Date.now()}`, incident, queuedAt: new Date().toISOString(), lastError: err.message },
          ]);
        }
        return { sent: false, queued: err.offline, error: err.message };
      }
    },
    [token, refresh, updateOutbox],
  );

  const flushOutbox = useCallback(async () => {
    if (!token) return 0;
    let sent = 0;
    const remaining: OutboxItem[] = [];
    for (const item of outboxRef.current) {
      try {
        await api.createIncident(token, item.incident);
        sent++;
      } catch (e) {
        remaining.push({ ...item, lastError: e instanceof Error ? e.message : String(e) });
      }
    }
    updateOutbox(remaining);
    if (sent) refresh();
    return sent;
  }, [token, refresh, updateOutbox]);

  const discardOutboxItem = useCallback(
    (localId: string) => updateOutbox(outboxRef.current.filter((i) => i.localId !== localId)),
    [updateOutbox],
  );

  useEffect(() => {
    loadOutbox().then((items) => {
      outboxRef.current = items;
      setOutbox(items);
    });
    loadPins();
    // Async: every state update inside happens after the awaited permission prompt.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    requestLocation();
    return () => watchRef.current?.remove();
  }, [loadPins, requestLocation]);

  const value = useMemo<AppValue>(
    () => ({
      pins, loading, error, lastUpdated, refresh, applyIncident,
      userLocation, locationStatus, requestLocation,
      selectedPinId, setSelectedPinId, focusPin, focusRequest,
      outbox, submitReport, flushOutbox, discardOutboxItem,
    }),
    [pins, loading, error, lastUpdated, refresh, applyIncident, userLocation, locationStatus, requestLocation, selectedPinId, focusPin, focusRequest,
      outbox, submitReport, flushOutbox, discardOutboxItem],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
