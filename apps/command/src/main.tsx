import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { persistQueryClient } from '@tanstack/react-query-persist-client';
import { RouterProvider } from '@tanstack/react-router';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CACHE_BUSTER, createUserPersister, queryClient } from '@/lib/query';
import { supabaseConfigured } from '@/lib/supabase';
import { createAppRouter } from '@/router';
import './styles.css';

const router = createAppRouter(queryClient);

/** Restores the signed-in user's cache from IndexedDB before the first route renders. */
function usePersistedCache(userId: string | undefined): boolean {
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    const [unsubscribe, restored] = persistQueryClient({
      queryClient,
      persister: createUserPersister(userId),
      buster: CACHE_BUSTER,
      maxAge: 24 * 60 * 60 * 1000,
      dehydrateOptions: {
        // Never persist signed URLs (they expire) or search results.
        shouldDehydrateQuery: (q) => q.state.status === 'success' && !['evidence', 'search'].includes(String(q.queryKey[0])),
      },
    });
    void restored.finally(() => setRestoredFor(userId));
    return unsubscribe;
  }, [userId]);
  return !userId || restoredFor === userId;
}

function App() {
  const auth = useAuth();
  const userId = auth.status === 'signed-in' ? auth.session?.user.id : undefined;
  const cacheReady = usePersistedCache(userId);
  const context = useMemo(() => ({ queryClient, auth: { status: auth.status, session: auth.session } }), [auth.status, auth.session]);

  // Re-run route guards whenever identity or the restored cache changes (e.g. sign-in → redirect).
  useEffect(() => {
    // Never while auth is still loading: a load with a "loading" context redirects to /login.
    if (auth.status !== 'loading' && cacheReady) void router.invalidate();
  }, [auth.status, cacheReady]);

  if (auth.status === 'loading' || !cacheReady) return <BootSplash />;
  // Give the router the resolved identity before its first load; otherwise the initial match runs with
  // the default "loading" context, redirects to /login, and bounces back (a visible flash on cold start).
  if (router.options.context.auth !== context.auth) router.update({ ...router.options, context });
  return <RouterProvider router={router} context={context} />;
}

function BootSplash() {
  // Paints in the same frame as the HTML; usually visible for <50 ms (session read from storage).
  return <div className="min-h-dvh bg-paper" aria-busy="true" aria-label="Loading MineX Command" />;
}

function MissingConfig() {
  return (
    <main className="mx-auto max-w-lg px-6 py-20 text-[14px]">
      <h1 className="text-[18px] font-semibold">MineX Command is not configured</h1>
      <p className="mt-2 text-ink-2">
        Set <code className="font-mono">VITE_SUPABASE_URL</code> and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in{' '}
        <code className="font-mono">apps/command/.env.local</code> and restart.
      </p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {supabaseConfigured ? (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryClientProvider>
    ) : (
      <MissingConfig />
    )}
  </StrictMode>,
);
