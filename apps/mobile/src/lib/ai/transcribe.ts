/**
 * Mobile entry point for voice-note transcription.
 *
 * Calls the secure web route `POST /api/ai/transcribe` with the user's Supabase
 * token. No provider secret is ever in the mobile bundle. When no provider is
 * configured server-side the route returns `{ available: false }` and the UI
 * shows "Transcription unavailable" — a transcript is NEVER fabricated here.
 */
import { getAiServerUrl } from './server';
import { supabase } from '@/lib/supabase';

export interface TranscribeResult {
  available: boolean;
  text?: string;
  language?: string | null;
  simulated: boolean;
  provider: string;
}

const TIMEOUT_MS = 45_000;

export async function transcribeRecording(uri: string): Promise<string | null> {
  const base = await getAiServerUrl();
  if (!base) return null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const form = new FormData();
    form.append('audio', { uri, type: 'audio/mp4', name: 'dictation.m4a' } as unknown as Blob);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const response = await fetch(base + '/api/ai/transcribe', {
      method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token }, body: form,
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!response.ok) return null;
    const result: TranscribeResult = await response.json();
    return result.available && !result.simulated ? result.text?.trim() || null : null;
  } catch {
    return null;
  }
}

export async function transcribeVoiceNote(
  evidenceId: string,
  languageHint?: string | null,
): Promise<TranscribeResult> {
  const base = await getAiServerUrl();
  if (!base) {
    return { available: false, simulated: false, provider: 'none' };
  }
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) return { available: false, simulated: false, provider: 'none' };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(`${base}/api/ai/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ evidenceId, languageHint: languageHint ?? null }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) return { available: false, simulated: false, provider: 'none' };
    return (await res.json()) as TranscribeResult;
  } catch {
    return { available: false, simulated: false, provider: 'none' };
  }
}
