/**
 * MineX AI backend: the hosted HTTPS API (Vercel, /api/ai/*), baked in at build
 * time from EXPO_PUBLIC_WEB_API_URL. Users never configure it. Inspections,
 * evidence and sync go straight to Supabase, so AI being unreachable only
 * disables assistance (risk falls back to the labelled on-device heuristic,
 * dictation reports "unavailable" and manual typing continues).
 */
import { env } from '@/lib/env';

export async function getAiServerUrl(): Promise<string> {
  return env.webApiUrl;
}
