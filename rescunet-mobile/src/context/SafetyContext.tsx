import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { SafetyVerificationModal } from '@/components/SafetyVerificationModal';
import { useToast } from '@/components/Toast';
import * as api from '@/lib/api';
import { toPoint } from '@/lib/geo';
import { clearStaleNotifications, pushData, setupNotifications } from '@/lib/notifications';
import { MAP_ROUTE } from '@/lib/routes';
import type { Incident } from '@/lib/types';
import { useApp } from './AppContext';
import { isOwnPin, useOwner } from './OwnerContext';

/**
 * Requester ↔ Helper coordination.
 *
 *  1. A new pin pushes "Emergency Nearby" to everyone within 10 km (server side).
 *  2. A helper taps "Offer Help" and later slides "Mark as Resolved": the pin turns
 *     pending_confirmation and the requester's phone gets "Are You Safe?".
 *  3. Only the requester confirms, with biometrics or their PIN, in
 *     SafetyVerificationModal; the pin then leaves the map (history stays in Profile).
 */
interface SafetyValue {
  /** The requester's own pins a helper marked resolved, waiting for "I'm safe". */
  pendingMine: Incident[];
  /**
   * Opens the safety check for one of the requester's own pins. With ask (from the
   * "Are You Safe?" notification) it first asks "I'm safe" / "I still need help";
   * otherwise it goes straight to the biometric / PIN check.
   */
  openVerification: (incidentId: string, options?: { ask?: boolean }) => void;
  offerHelp: (pin: Incident) => Promise<void>;
  /** Helper slid "Mark as Resolved". Resolves nothing: it asks the requester to confirm. */
  requestResolution: (pin: Incident) => Promise<void>;
  /** Requester answers "I still need help". */
  declineResolution: (pin: Incident) => Promise<void>;
  /** Incident id with a request in flight. */
  busyId: string | null;
}

const SafetyContext = createContext<SafetyValue | null>(null);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

export function SafetyProvider({ children }: { children: ReactNode }) {
  const { status, token, profile, myIncidents, refreshProfile } = useOwner();
  const { pins, lastUpdated, error, refresh, applyIncident, focusPin, userLocation, requestLocation } = useApp();
  const toast = useToast();
  const [active, setActive] = useState<{ id: string; ask: boolean; helperName?: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const handled = useRef(new Set<string>());
  /** Open pins this user offered help on, and pins already thanked for (push or in-app). */
  const helping = useRef(new Map<string, Incident>());
  const thanked = useRef(new Set<string>());

  const onTap = useCallback(
    (response: Notifications.NotificationResponse | null) => {
      const data = pushData(response?.notification);
      if (!response || !data) return;
      const key = response.notification.request.identifier;
      if (handled.current.has(key)) return;
      handled.current.add(key);
      Notifications.dismissNotificationAsync(key).catch(() => {});
      Notifications.clearLastNotificationResponseAsync().catch(() => {});
      refresh();
      if (data.action === 'VERIFY_SAFETY') {
        // Open the app on the question itself: "I'm safe" / "I still need help".
        setActive({ id: data.incidentId, ask: true, helperName: data.helperName });
      } else if (data.action === 'VIEW_INCIDENT') {
        focusPin(data.incidentId);
        router.navigate(MAP_ROUTE);
      } else if (data.action === 'INCIDENT_RESOLVED') {
        router.navigate(MAP_ROUTE);
        toast.show({ kind: 'success', title: 'Emergency resolved', message: 'The person is safe. No help is needed any more.' });
      }
    },
    [refresh, focusPin, toast],
  );

  useEffect(() => {
    if (status !== 'ready') return;
    setupNotifications();
    // Taps while the app is open or in the background…
    const tapSub = Notifications.addNotificationResponseReceivedListener(onTap);
    // …the tap that launched the app from closed…
    Notifications.getLastNotificationResponseAsync().then(onTap).catch(() => {});
    // …and pushes arriving while the app is open: reload so the banner and pins update at once.
    const recvSub = Notifications.addNotificationReceivedListener((n) => {
      const data = pushData(n);
      if (!data) return;
      // The push banner already says thank you: don't repeat it in the app.
      if (data.action === 'HELP_THANKS') thanked.current.add(data.incidentId);
      if (data.action === 'INCIDENT_RESOLVED') {
        thanked.current.add(data.incidentId);
        toast.show({ kind: 'success', title: 'Emergency resolved', message: n.request.content.body ?? 'No help is needed any more.' });
      }
      refresh();
    });
    return () => {
      tapSub.remove();
      recvSub.remove();
    };
  }, [status, onTap, refresh, toast]);

  // Each time the open emergencies are (re)loaded, clear notifications about ones that are over:
  // the server already swaps them for "Resolved" on Android, this tidies up whatever is left.
  useEffect(() => {
    if (status !== 'ready' || !lastUpdated || error) return;
    const open = new Map(pins.map((p) => [p.id, p.status]));
    clearStaleNotifications((id) => open.get(id));
  }, [status, pins, lastUpdated, error]);

  // When a pin this user helped with leaves the map, the requester confirmed they are safe:
  // say thank you in the app too (covers Expo Go and phones without push).
  useEffect(() => {
    if (!profile) return;
    const open = new Set(pins.map((p) => p.id));
    for (const [id, pin] of helping.current) {
      if (open.has(id)) continue;
      helping.current.delete(id);
      if (thanked.current.has(id)) continue;
      thanked.current.add(id);
      toast.show({
        kind: 'success',
        title: `Thank you for helping, ${firstName(profile.name)}! 💚`,
        message: `${firstName(pin.creatorSnapshot.name)} confirmed they're safe. Your help with “${pin.title}” made a real difference.`,
        duration: 6000,
      });
    }
    for (const p of pins) {
      if (isOwnPin(p, profile)) continue;
      const helped = p.helpers.some((h) => h.userId === profile.userId) || p.resolutionRequestedBy?.userId === profile.userId;
      if (helped) helping.current.set(p.id, p);
    }
  }, [pins, profile, toast]);

  // Newest copy of each of my pins from either list, then the ones waiting for me.
  const pendingMine = useMemo(() => {
    if (!profile) return [];
    const byId = new Map<string, Incident>();
    for (const p of [...myIncidents, ...pins]) {
      if (!isOwnPin(p, profile)) continue;
      const seen = byId.get(p.id);
      if (!seen || p.updatedAt >= seen.updatedAt) byId.set(p.id, p);
    }
    return [...byId.values()].filter((p) => p.status === 'pending_confirmation');
  }, [myIncidents, pins, profile]);

  const here = useCallback(async () => {
    const c = userLocation ?? (await requestLocation());
    return c ? toPoint(c) : undefined;
  }, [userLocation, requestLocation]);

  const run = useCallback(
    async (pin: Incident, task: (t: string) => Promise<void>) => {
      if (!token || busyId) return;
      setBusyId(pin.id);
      try {
        await task(token);
      } catch (e) {
        toast.show({ kind: 'error', title: 'Could not update', message: message(e) });
        refresh();
      } finally {
        setBusyId(null);
      }
    },
    [token, busyId, toast, refresh],
  );

  const offerHelp = useCallback(
    (pin: Incident) =>
      run(pin, async (t) => {
        const incident = await api.offerHelp(pin.id, t, await here());
        applyIncident(incident);
        refreshProfile(); // adds it to Profile → Help offered
        toast.show({
          kind: 'success',
          title: 'You offered help',
          message: `${pin.creatorSnapshot.name} has been told you are coming. Call or get directions from the card.`,
        });
      }),
    [run, here, applyIncident, refreshProfile, toast],
  );

  const requestResolution = useCallback(
    (pin: Incident) =>
      run(pin, async (t) => {
        const { incident, requesterName, notified } = await api.requestResolution(pin.id, t, await here());
        applyIncident(incident);
        refreshProfile();
        toast.show({
          kind: 'success',
          title: `Confirmation request sent to ${requesterName}`,
          message: notified
            ? 'Waiting for safety verification.'
            : 'Waiting for safety verification. They will be asked the next time they open RescuNet.',
          duration: 5000,
        });
      }),
    [run, here, applyIncident, refreshProfile, toast],
  );

  const declineResolution = useCallback(
    (pin: Incident) =>
      run(pin, async (t) => {
        const incident = await api.declineResolution(pin.id, t);
        applyIncident(incident);
        toast.show({ kind: 'warning', title: 'Still active', message: 'Your emergency stays on the map and helpers have been told.' });
      }),
    [run, applyIncident, toast],
  );

  const close = useCallback(() => setActive(null), []);
  const openVerification = useCallback(
    (id: string, options?: { ask?: boolean }) => setActive({ id, ask: !!options?.ask }),
    [],
  );

  const value = useMemo<SafetyValue>(
    () => ({ pendingMine, openVerification, offerHelp, requestResolution, declineResolution, busyId }),
    [pendingMine, openVerification, offerHelp, requestResolution, declineResolution, busyId],
  );

  return (
    <SafetyContext.Provider value={value}>
      {children}
      {active ? (
        <SafetyVerificationModal
          key={`${active.id}-${active.ask}`}
          incidentId={active.id}
          ask={active.ask}
          helperName={active.helperName}
          onDecline={declineResolution}
          declining={busyId === active.id}
          onClose={close}
        />
      ) : null}
    </SafetyContext.Provider>
  );
}

export function useSafety(): SafetyValue {
  const ctx = useContext(SafetyContext);
  if (!ctx) throw new Error('useSafety must be used inside SafetyProvider');
  return ctx;
}
