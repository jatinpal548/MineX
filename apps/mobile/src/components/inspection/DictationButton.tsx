import { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import * as FileSystem from 'expo-file-system';
import { theme } from '@/lib/theme';
import { AppText, IconButton } from '@/components/ui';
import { cancelActiveRecording, startRecording, stopRecording } from '@/lib/media/audio';
import { transcribeRecording } from '@/lib/ai/transcribe';

type State = 'idle' | 'starting' | 'recording' | 'transcribing';
const MAX_MS = 60_000;

/**
 * Hook: record -> transcribe (Groq Whisper via the MineX API) -> hand text back.
 * Hindi, English and mixed speech; the result is inserted as editable text.
 */
export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<State>('idle');
  const [message, setMessage] = useState('');
  const [seconds, setSeconds] = useState(0);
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
    let result: Awaited<ReturnType<typeof transcribeRecording>> = { text: null, reason: 'empty' };
    // expo-av can report durationMillis 0 on Android; trust the file size as well.
    if (audio && (audio.durationMs >= 350 || (audio.sizeBytes ?? 0) > 4000)) {
      result = await transcribeRecording(audio.uri);
    }
    if (audio) await FileSystem.deleteAsync(audio.uri, { idempotent: true }).catch(() => {});
    if (!live.current) return;
    if (result.text) {
      latest.current(result.text);
      setMessage('Transcribed. Check and edit the text.');
    } else {
      setMessage(
        result.reason === 'offline'
          ? 'No connection for transcription. Type instead.'
          : result.reason === 'empty'
            ? 'Nothing was heard. Hold the phone closer and try again.'
            : 'Transcription failed. Try again or type.',
      );
    }
    setState('idle');
  }

  useEffect(() => {
    if (state !== 'recording') return;
    setSeconds(0);
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    const timer = setTimeout(() => void finish(), MAX_MS);
    return () => {
      clearInterval(tick);
      clearTimeout(timer);
    };
  }, [state]);

  async function begin() {
    setState('starting');
    setMessage('');
    const r = await startRecording().catch(() => ({ ok: false, reason: 'error' }) as const);
    if (!live.current) {
      if (r.ok) await cancelActiveRecording();
      return;
    }
    if (!r.ok) {
      setMessage(r.reason === 'permission' ? 'Allow microphone access in Settings to dictate.' : 'Microphone unavailable. Type instead.');
      setState('idle');
      return;
    }
    recording.current = true;
    setState('recording');
  }

  const toggle = () => void (state === 'recording' ? finish() : state === 'idle' ? begin() : undefined);
  return { state, message, seconds, toggle };
}

type FieldProps = Omit<TextInputProps, 'style'> & {
  value: string;
  onChangeText: (text: string) => void;
  /** How dictated text is merged: appended on a new line (default) or replacing. */
  mode?: 'append' | 'replace';
};

/** Text input with an inline microphone for Hindi / English / Hinglish dictation. */
export function DictationField({ value, onChangeText, mode = 'append', multiline, maxLength = 4000, ...rest }: FieldProps) {
  const valueRef = useRef(value);
  valueRef.current = value;
  const { state, message, seconds, toggle } = useDictation((text) => {
    const next = mode === 'replace' ? text : [valueRef.current.trim(), text].filter(Boolean).join(multiline ? '\n' : ' ');
    onChangeText(next.slice(0, maxLength));
  });
  const recording = state === 'recording';
  return (
    <View>
      <View style={[styles.box, recording && styles.boxRecording]}>
        <TextInput
          {...rest}
          value={value}
          onChangeText={onChangeText}
          multiline={multiline}
          maxLength={maxLength}
          placeholderTextColor={theme.color.textSecondary}
          style={[styles.input, multiline && styles.multiline]}
        />
        <IconButton
          icon={recording ? 'stop' : 'mic'}
          onPress={toggle}
          disabled={state === 'starting' || state === 'transcribing'}
          accessibilityLabel={recording ? 'Stop and transcribe' : 'Dictate in Hindi or English'}
          color={recording ? theme.color.status.highRisk.text : theme.color.textSecondary}
        />
      </View>
      {recording || state === 'transcribing' || message ? (
        <AppText variant="caption" tone="secondary" style={styles.hint} accessibilityLiveRegion="polite">
          {recording ? `● Listening 0:${String(seconds).padStart(2, '0')} · tap stop when done` : state === 'transcribing' ? 'Transcribing… you can keep typing' : message}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
  },
  boxRecording: { borderColor: theme.color.status.highRisk.solid },
  input: {
    flex: 1,
    minHeight: theme.control.md,
    color: theme.color.textPrimary,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    fontSize: theme.fontSize.md,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  hint: { marginTop: theme.spacing[1] },
});
