import type { LatLng } from './types';

const EARTH_RADIUS_M = 6371008.8;

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

/** Great-circle distance in meters between two coordinates. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Centro de referencia (Bucaramanga) usado solo como respaldo visual. */
export const FALLBACK_LOCATION: LatLng = {
  latitude: 7.1193,
  longitude: -73.1227,
};

/** Creates a coordinate near the fallback point, used by the offline demo mode. */
export function simulatedPosition(): LatLng {
  const latOffset = (Math.random() - 0.5) * 0.008;
  const lngOffset = (Math.random() - 0.5) * 0.008;
  return {
    latitude: FALLBACK_LOCATION.latitude + latOffset,
    longitude: FALLBACK_LOCATION.longitude + lngOffset,
  };
}

/** Formatea coordenadas con suficientes decimales para ubicar una persona. */
export function formatCoords(latitude: number, longitude: number, decimals = 5): string {
  return `${latitude.toFixed(decimals)}, ${longitude.toFixed(decimals)}`;
}

/** Enlace público de Google Maps para revisar la ubicación desde el navegador. */
export function mapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

export function formatAccuracy(accuracyM: number | null | undefined): string {
  if (accuracyM === null || accuracyM === undefined || Number.isNaN(accuracyM)) {
    return '—';
  }
  return `±${Math.round(accuracyM)} m`;
}

const MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function isSameDay(a: Date, b: Date) {
  return startOfDay(a) === startOfDay(b);
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function formatDateShort(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatDateLong(iso: string): string {
  const date = new Date(iso);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatDateHeading(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (isSameDay(date, today)) return 'Hoy';
  if (isSameDay(date, yesterday)) return 'Ayer';
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatDateTime(iso: string): string {
  return `${formatDateHeading(iso)}, ${formatTime(iso)}`;
}

export function formatRelative(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return 'ahora mismo';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} d`;
  return formatDateShort(iso);
}

export function formatDue(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return 'Vencida';
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 60) return `Vence en ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Vence en ${hours} h`;
  return `Vence ${formatDateShort(iso)}`;
}

/** true cuando la fecha límite ya pasó. */
export function isPastDue(iso: string): boolean {
  return new Date(iso).getTime() <= Date.now();
}

export function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export function formatToday(): string {
  const now = new Date();
  return `${WEEKDAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`.replace(
    /^./,
    (c) => c.toUpperCase(),
  );
}

export function isToday(iso: string): boolean {
  return isSameDay(new Date(iso), new Date());
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
