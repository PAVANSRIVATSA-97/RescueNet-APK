import type { Href } from 'expo-router';

/** The Map tab, (tabs)/index. The typed-routes generator lists it only as "/index". */
export const MAP_ROUTE = '/' as Href;

/** Full details of one emergency (requester, helpers, timeline): app/incident/[id]. */
export const incidentRoute = (id: string) => `/incident/${encodeURIComponent(id)}` as Href;
