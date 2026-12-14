'use client';

import { createClient } from '@/lib/supabase/client';

/**
 * Use the same browser client and session as sign-in. Supabase can then
 * propagate auth token refreshes to the Realtime connection.
 */

export function getRealtimeClient() {
  return createClient();
}
