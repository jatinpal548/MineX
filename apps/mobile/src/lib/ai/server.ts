/**
 * AI server address, changeable at runtime (Profile > AI server) so the demo
 * laptop's IP can change without rebuilding the APK. Falls back to the
 * build-time EXPO_PUBLIC_WEB_API_URL. Inspections, evidence and sync never use
 * this server; they go straight to Supabase, so an unreachable AI server only
 * disables AI assistance (risk classification falls back to the labelled
 * on-device heuristic, dictation reports "unavailable").
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { env } from '@/lib/env';

const KEY = 'minex.aiServerUrl';
let cached: string | null | undefined;

export function normaliseServerUrl(input: string): string | null {
  let v = input.trim().replace(/\/+$/, '');
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = `http://${v}`;
  try {
    const u = new URL(v);
    if (!u.hostname) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

export async function getAiServerUrl(): Promise<string> {
  if (cached === undefined) cached = await AsyncStorage.getItem(KEY);
  return cached || env.webApiUrl;
}

/** Saves an override; an empty value restores the build-time default. */
export async function setAiServerUrl(url: string | null): Promise<void> {
  cached = url || null;
  if (url) await AsyncStorage.setItem(KEY, url);
  else await AsyncStorage.removeItem(KEY);
}

/** Checks the server's health endpoint (4 s). */
export async function testAiServer(url: string): Promise<{ ok: boolean; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${url}/healthz`, { signal: controller.signal });
    return res.ok
      ? { ok: true, message: 'Connected. AI analysis and dictation are available.' }
      : { ok: false, message: `Server answered with HTTP ${res.status}.` };
  } catch {
    return {
      ok: false,
      message: 'Could not reach the server. Check the address and that the phone and laptop share a network.',
    };
  } finally {
    clearTimeout(timer);
  }
}
