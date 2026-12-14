import { QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { del, get, set } from 'idb-keyval';

/**
 * Cache policy:
 *  - Data is shown from cache immediately and revalidated in the background when older than 30 s.
 *  - Realtime events invalidate exactly the affected keys (see lib/realtime.ts), so staleTime can stay long
 *    without showing old data.
 *  - The cache is persisted to IndexedDB per user, so a returning user sees their last screen at once.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 24 * 60 * 60 * 1000,
      refetchOnWindowFocus: true,
      retry: (failureCount, error) => {
        const code = (error as { code?: string }).code;
        // Permission / not-found errors will not fix themselves.
        if (code === '42501' || code === 'PGRST116' || code === 'PGRST301') return false;
        return failureCount < 2;
      },
    },
    mutations: { retry: 0 },
  },
});

/** One IndexedDB entry per signed-in user; cleared on sign-out. */
export function createUserPersister(userId: string) {
  const key = `minex.command.cache.${userId}`;
  return createAsyncStoragePersister({
    key,
    storage: {
      getItem: (k) => get<string>(k).then((v) => v ?? null),
      setItem: (k, v) => set(k, v),
      removeItem: (k) => del(k),
    },
    throttleTime: 1500,
  });
}

export async function clearUserCache(userId: string) {
  queryClient.clear();
  await del(`minex.command.cache.${userId}`);
}

/** Bump when the shape of cached data changes, so old persisted caches are discarded. */
export const CACHE_BUSTER = 'v2.0.0';
