/**
 * Real device location capture. Never fabricates coordinates.
 *
 * Returns a discriminated result so the UI can show the true state:
 *   captured | denied | blocked | unavailable | timeout
 */
import { Accuracy, getCurrentPositionAsync } from 'expo-location';
import { ensureLocationPermission } from '@/lib/media/permissions';
import type { LocationResult } from '@/lib/media/types';

const TIMEOUT_MS = 3500;

export async function captureLocation(): Promise<LocationResult> {
  const perm = await ensureLocationPermission().catch(() => null);
  if (!perm) return { status: 'unavailable' };
  if (!perm.granted) return { status: perm.canAskAgain ? 'denied' : 'blocked' };

  const requestedAt = Date.now();
  let last: LocationResult = { status: 'unavailable' };
  for (const accuracy of [Accuracy.Balanced, Accuracy.High]) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const position = await Promise.race([
        getCurrentPositionAsync({ accuracy }),
        new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TIMEOUT_MS); }),
      ]);
      if (!position) last = { status: 'timeout' };
      else if (position.timestamp >= requestedAt && Number.isFinite(position.coords.latitude) && Number.isFinite(position.coords.longitude)) {
        return {
          status: 'captured', latitude: position.coords.latitude, longitude: position.coords.longitude,
          accuracy: position.coords.accuracy ?? null, capturedAt: new Date(position.timestamp).toISOString(),
        };
      }
    } catch {
      last = { status: 'unavailable' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return last;
}

/** "18.2456, 82.6781" - trimmed precision for the UI. */
export function formatCoords(lat?: number, lng?: number): string {
  if (typeof lat !== 'number' || typeof lng !== 'number') return '-';
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}
