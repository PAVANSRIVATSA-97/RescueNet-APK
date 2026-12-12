import type { MapIconName } from './mapIcons';
import type { Category, Severity } from './types';

export interface SeverityOption {
  value: Severity;
  label: string;
  emoji: string;
  color: string;
}

export const SEVERITIES: SeverityOption[] = [
  { value: 'low', label: 'Low', emoji: '🟦', color: '#2563EB' },
  { value: 'medium', label: 'Medium', emoji: '⚠️', color: '#F59E0B' },
  { value: 'high', label: 'High', emoji: '🔶', color: '#EA580C' },
  { value: 'critical', label: 'Critical', emoji: '🚨', color: '#DC2626' },
];

export function severityOf(s: string | undefined): SeverityOption {
  return SEVERITIES.find((o) => o.value === s) ?? SEVERITIES[1];
}

export interface CategoryOption {
  value: Category;
  label: string;
  color: string;
  /** MaterialCommunityIcons name: used natively and (as SVG) on the map. */
  icon: MapIconName;
}

export const CATEGORIES: CategoryOption[] = [
  { value: 'medical', label: 'Medical / Injury', color: '#DC2626', icon: 'heart-pulse' },
  { value: 'flood', label: 'Flood / Water', color: '#2563EB', icon: 'home-flood' },
  { value: 'fire', label: 'Fire / Hazard', color: '#EA580C', icon: 'fire' },
  { value: 'power', label: 'Power Outage', color: '#D97706', icon: 'flash-alert' },
  { value: 'road', label: 'Road Blocked', color: '#7C3AED', icon: 'alert-octagon' },
  { value: 'other', label: 'Other', color: '#475569', icon: 'alert-circle' },
];

/** Resolved incidents share one look on the map. */
export const RESOLVED_STYLE = { color: '#16A34A', icon: 'check-circle' as MapIconName };

export function categoryOf(c: string | undefined): CategoryOption {
  return CATEGORIES.find((o) => o.value === c) ?? CATEGORIES[CATEGORIES.length - 1];
}

export const isCategory = (c: unknown): c is Category => CATEGORIES.some((o) => o.value === c);
export const isSeverity = (s: unknown): s is Severity => SEVERITIES.some((o) => o.value === s);
