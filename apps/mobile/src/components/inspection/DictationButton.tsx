import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import * as FileSystem from 'expo-file-system';
import { AppButton, AppText } from '@/components/ui';
import { cancelActiveRecording, startRecording, stopRecording } from '@/lib/media/audio';
import { transcribeRecording } from '@/lib/ai/transcribe';

export function DictationButton({ onText, disabled }: { onText: (text: string) => void; disabled?: boolean }) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'transcribing'>('idle');
  const [message, setMessage] = useState('');
  const live = useRef(true);
  const recording = useRef(false);
  const latest = useRef(onText);
  latest.current = onText;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (recording.current) void cancelActiveRecording();
    };
  }, []);

  async function finish() {
    if (!recording.current) return;
    recording.current = false;
    setState('transcribing');
    const audio = await stopRecording();
    let text: string | null = null;
    if (audio) {
      if (audio.durationMs >= 350) text = await transcribeRecording(audio.uri);
      await FileSystem.deleteAsync(audio.uri, { idempotent: true }).catch(() => {});
    }
    if (!live.current) return;
    if (text) {
      latest.current(text);
      setMessage('Review and edit the transcription before submitting.');
    } else {
      setMessage('Transcription is unavailable. Try again in a quieter place or type your notes.');
    }
    setState('idle');
  }

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setTimeout(() => { void finish(); }, 45_000);
    return () => clearTimeout(timer);
  }, [state]);

  async function begin() {
    setState('starting');
    setMessage('');
    const result = await startRecording().catch(() => ({ ok: false, reason: 'error' } as const));
    if (!live.current) {
      if (result.ok) await cancelActiveRecording();
      return;
    }
    if (!result.ok) {
      setMessage(result.reason === 'permission' ? 'Allow microphone access in Settings, or type your notes.' : 'Microphone unavailable. You can type your notes.');
      setState('idle');
      return;
    }
    recording.current = true;
    setState('recording');
  }

  const label = state === 'recording' ? 'Stop and transcribe' : state === 'transcribing' ? 'Transcribing…' : 'Dictate notes';
  return (
    <View>
      <AppButton label={label} icon={state === 'recording' ? 'stop' : 'mic'} variant="secondary"
        disabled={state === 'starting' || state === 'transcribing' || (disabled && state !== 'recording')}
        onPress={() => void (state === 'recording' ? finish() : begin())} />
      {state === 'recording' || message ? (
        <AppText variant="caption" tone="secondary" accessibilityLiveRegion="polite">
          {state === 'recording' ? 'Recording · Hindi, English or Hinglish' : message}
        </AppText>
      ) : null}
    </View>
  );
}
