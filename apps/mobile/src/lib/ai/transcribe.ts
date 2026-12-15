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

export type DictationResult = { text: string | null; reason?: 'unconfigured' | 'offline' | 'empty' | 'failed' };

export async function transcribeRecording(uri: string): Promise<DictationResult> {
  const base = await getAiServerUrl();
  if (!base) return { text: null, reason: 'unconfigured' };
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { text: null, reason: 'failed' };
  const form = new FormData();
  form.append('audio', { uri, type: 'audio/mp4', name: 'dictation.m4a' } as unknown as Blob);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(base + '/api/ai/transcribe', {
      method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token }, body: form,
      signal: controller.signal,
    });
    if (!response.ok) return { text: null, reason: 'failed' };
    const result: TranscribeResult = await response.json();
    const text = result.available && !result.simulated ? result.text?.trim() || null : null;
    return text ? { text } : { text: null, reason: result.available ? 'empty' : 'failed' };
  } catch {
    return { text: null, reason: 'offline' };
  } finally {
    clearTimeout(timer);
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
