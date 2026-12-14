import { DictationButton } from '@/components/inspection/DictationButton';
import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, TextInput } from 'react-native';
import { AppButton, AppCard, AppText } from '@/components/ui';
import { CameraCaptureModal } from '@/components/inspection/CameraCaptureModal';
import { useConnectivity } from '@/lib/connectivity';
import { compressForUpload, readAsArrayBuffer } from '@/lib/media/image';
import type { LocationResult, PendingImage } from '@/lib/media/types';
import { supabase } from '@/lib/supabase';
import { theme } from '@/lib/theme';

interface Attempt {
  id: string;
  code: string;
  expires_at: string;
}

export function WorkProof({ actionId, prompt, checks, canSubmit, onSubmitted }: {
  actionId: string;
  prompt: string;
  checks: string[];
  canSubmit: boolean;
  onSubmitted: () => Promise<void>;
}) {
  const { online } = useConnectivity();
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [photo, setPhoto] = useState<PendingImage | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  const [notes, setNotes] = useState('');
  const [photoLocation, setPhotoLocation] = useState<LocationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadStarted, setUploadStarted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const running = useRef(false);
  const bucket = supabase.storage.from('work-proof');

  useEffect(() => {
    if (!attempt) return;
    const expiresAt = Date.parse(attempt.expires_at);
    const update = () => setSeconds(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [attempt]);

  async function run(operation: () => Promise<void>) {
    if (running.current || !online) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save work proof.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function getCode(replace: boolean) {
    return run(async () => {
      const { data, error: issueError } = await supabase.rpc('issue_work_proof', {
        p_action: actionId, p_replace: replace,
      });
      if (issueError) throw new Error(issueError.message);
      const next = data as Attempt;
      const { data: existing } = await bucket.createSignedUrl(`${next.id}.jpg`, 900);
      setPhoto(null);
      setPhotoLocation(null);
      setUploadedUrl(existing?.signedUrl ?? null);
      setUploadStarted(Boolean(existing?.signedUrl));
      setAttempt(next);
    });
  }

  function submit() {
    if (!attempt || (!photo && !uploadedUrl)) return;
    const path = `${attempt.id}.jpg`;
    return run(async () => {
      if (!uploadedUrl && photo) {
        setUploadStarted(true);
        const image = await compressForUpload(photo);
        const bytes = await readAsArrayBuffer(image.uri);
        const { error: uploadError } = await bucket.upload(path, bytes, { contentType: 'image/jpeg' });
        if (uploadError) {
          // The first upload may have committed before the connection dropped.
          const { data } = await bucket.createSignedUrl(path, 900);
          if (!data?.signedUrl) throw new Error(uploadError.message);
          setUploadedUrl(data.signedUrl);
        }
      }
      const fix = await photo?.locationFix;
      const { error: submitError } = await supabase.rpc('submit_work_proof_with_capture', {
        p_action: actionId, p_attempt: attempt.id, p_code: attempt.code, p_notes: notes.trim(),
        p_photo_at: photo?.capturedAt ?? null,
        p_lat: fix?.latitude ?? null, p_lng: fix?.longitude ?? null,
        p_accuracy: fix?.accuracy ?? null, p_fix_at: fix?.capturedAt ?? null,
      });
      if (submitError) throw new Error(submitError.message);
      setAttempt(null);
      setPhoto(null);
      setUploadedUrl(null);
      setNotes('');
      await onSubmitted();
    });
  }

  const preview = uploadedUrl ?? photo?.uri;
  return (
    <AppCard style={styles.card}>
      <AppText variant="subheading">One-Time Work Proof</AppText>
      <AppText variant="body">{prompt}</AppText>
      {checks.map((check, index) => <AppText key={index} variant="caption">• {check}</AppText>)}
      {canSubmit && !online ? <AppText variant="caption">Connect to get a code and submit proof.</AppText> : null}
      {canSubmit && !attempt ? (
        <AppButton label="Start verification" disabled={!online || busy} onPress={() => void getCode(false)} />
      ) : null}
      {canSubmit && attempt ? (
        <>
          <AppText variant="heading" accessibilityLabel={`Proof code ${attempt.code}`}>{attempt.code}</AppText>
          <AppText variant="caption">
            {seconds > 0 ? `Expires in ${Math.floor(seconds / 60)}m ${seconds % 60}s` : 'Code expired. Get a fresh code.'}
          </AppText>
          <AppText variant="body">From a safe position, capture the completed work and a board with this code in the same frame.</AppText>
          {preview ? <Image source={{ uri: preview }} style={styles.photo} resizeMode="contain" /> : null}
          {photo ? <AppText variant="caption">{photoLocation ? 'Photo location: ' + photoLocation.status : 'Finding photo location…'}</AppText> : null}
          {!uploadStarted ? <AppButton label={photo ? 'Retake photo' : 'Capture proof photo'}
            disabled={!online || busy || seconds === 0} onPress={() => setCamera(true)} /> : null}
          <TextInput accessibilityLabel="Completion notes" placeholder="Completion notes (optional)"
            placeholderTextColor={theme.color.textSecondary} value={notes} onChangeText={setNotes}
            editable={!busy} maxLength={2000} multiline style={styles.input} />
          <DictationButton onText={(text) => setNotes((current) => [current.trim(), text].filter(Boolean).join('\n').slice(0, 2000))} />
          <AppButton label="Submit proof for review" loading={busy}
            disabled={!online || busy || seconds === 0 || !preview} onPress={() => void submit()} />
          <AppButton label="Get a fresh code" variant="secondary" disabled={!online || busy}
            onPress={() => void getCode(true)} />
        </>
      ) : null}
      {error ? <AppText variant="caption" color={theme.color.status.critical.text}>{error}</AppText> : null}
      {camera ? <CameraCaptureModal visible onClose={() => setCamera(false)} onCapture={(image) => {
        setPhoto(image);
        setPhotoLocation(null);
        void image.locationFix?.then(setPhotoLocation);
        setCamera(false);
      }} /> : null}
    </AppCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: theme.spacing[3] },
  photo: { height: 180, width: '100%' },
  input: {
    borderWidth: 1,
    borderColor: theme.color.border,
    borderRadius: theme.radius.md,
    minHeight: 60,
    color: theme.color.textPrimary,
    padding: theme.spacing[3],
    textAlignVertical: 'top',
  },
});
