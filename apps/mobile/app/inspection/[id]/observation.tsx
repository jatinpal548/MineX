import { DictationField } from '@/components/inspection/DictationButton';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { theme } from '@/lib/theme';
import { useFieldUser } from '@/hooks/useFieldUser';
import {
  Screen,
  AppHeader,
  AppText,
  AppButton,
  AppCard,
  StatusBadge,
  PressableScale,
  SectionHeader,
} from '@/components/ui';
import { Icon } from '@/components/Icon';
import { useInspection } from '@/features/inspection/InspectionContext';
import {
  createCorrectiveActionOffline,
  createObservationOffline,
  saveAiAnalysisOffline,
  saveResponsesOffline,
  updateObservationOffline,
} from '@/features/inspection/offlineRepo';
import { isHighOrCritical, type DraftObservation } from '@/features/inspection/types';
import { EvidenceCapture } from '@/components/inspection/EvidenceCapture';
import type { LocationResult } from '@/lib/media/types';
import { useI18n } from '@/lib/i18n';
import { classifyRisk, type RiskAnalysis } from '@/lib/ai/classifyRisk';
import type { RiskLevel } from '@coalguard/types';

const RISK_TONE: Record<RiskLevel, 'safe' | 'warning' | 'highRisk' | 'critical'> = {
  low: 'safe',
  medium: 'warning',
  high: 'highRisk',
  critical: 'critical',
};

function confirmCritical(): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      'Confirm critical severity',
      'Critical findings alert the mine manager immediately. Confirm the area is made safe and the severity is correct.',
      [
        { text: 'Review', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Confirm critical', style: 'destructive', onPress: () => resolve(true) },
      ],
    ),
  );
}

export default function ObservationScreen() {
  const { id, itemId } = useLocalSearchParams<{ id: string; itemId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useFieldUser();
  const { t } = useI18n();
  const { draft, mergeObservation, setNotes } = useInspection();

  const item = useMemo(() => draft?.items.find((i) => i.id === itemId), [draft, itemId]);
  const existing = useMemo(
    () => draft?.observations.find((o) => o.id === item?.observationId),
    [draft, item],
  );

  const [obsId, setObsId] = useState<string | null>(existing?.id ?? null);
  const [evidenceCount, setEvidenceCount] = useState(existing?.evidenceCount ?? 0);
  const [title, setTitle] = useState(existing?.title ?? item?.prompt ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [category, setCategory] = useState(existing?.category ?? item?.section ?? '');
  const [risk, setRisk] = useState<RiskLevel | null>(existing?.risk ?? 'medium');
  const [riskTouched, setRiskTouched] = useState(false);
  const aiRequest = useRef(0);
  const lastAiKey = useRef<string | null>(existing?.aiRationale ? 'restored' : null);

  const [ai, setAi] = useState<RiskAnalysis | null>(
    existing?.aiRationale
      ? {
          risk: existing.risk,
          confidence: 0,
          rationale: existing.aiRationale,
          recommendations: existing.aiRecommendations,
          simulated: existing.aiSimulated,
          source: existing.aiSource ?? 'on-device',
        }
      : null,
  );
  const [aiAnalysisId, setAiAnalysisId] = useState<string | null>(existing?.aiAnalysisId ?? null);
  const [caId, setCaId] = useState<string | null>(existing?.correctiveActionId ?? null);

  const [busy, setBusy] = useState<null | 'ai' | 'ca' | 'save'>(null);
  const [error, setError] = useState<string | null>(null);
  const [location, setLocation] = useState<LocationResult | null>(null);

  // Prefer the mine id already on the loaded inspection draft (survives an
  // offline cold start via the local snapshot); fall back to the user's
  // resolved mine context only when the draft has not loaded yet.
  const mineId = draft?.mineId ?? user.mine.mineId;
  const canSubmitTitle = title.trim().length >= 3;

  const buildDraftObservation = useCallback(
    (overrides: Partial<DraftObservation> = {}): DraftObservation => ({
      id: obsId ?? 'pending',
      inspectionItemId: itemId ?? null,
      checklistItemId: item?.checklistItemId ?? null,
      title: title.trim(),
      description: description.trim(),
      category: category.trim() || null,
      risk: risk ?? 'medium',
      aiAnalysisId,
      aiRationale: ai?.rationale ?? null,
      aiRecommendations: ai?.recommendations ?? [],
      aiSimulated: ai?.simulated ?? false,
      aiSource: ai?.source ?? null,
      correctiveActionId: caId,
      correctiveActionPriority: caId && risk && isHighOrCritical(risk) ? risk : null,
      evidenceCount,
      photoException: null,
      hasLocation: existing?.hasLocation ?? false,
      ...overrides,
    }),
    [
      obsId,
      itemId,
      item,
      title,
      description,
      category,
      risk,
      aiAnalysisId,
      ai,
      caId,
      evidenceCount,
      existing?.hasLocation,
    ],
  );

  /** create the observation row on first need (AI, evidence or Save). */
  const ensureObservation = useCallback(async (): Promise<string> => {
    if (obsId) return obsId;
    if (!id || !mineId || !user.userId) throw new Error('Missing inspection context.');

    // The observation's `inspection_item_id` FK points at this checklist item.
    // The checklist screen may not have flushed it to Supabase yet, so persist
    // it first (it carries a stable client id) - otherwise the insert fails
    // with a foreign-key error.
    const linkItemId = item && (item.response || item.notes.trim()) ? item.id : null;
    if (item && linkItemId) {
      await saveResponsesOffline(id, [item]);
    }

    const newObsId = await createObservationOffline({
      inspectionId: id,
      inspectionItemId: linkItemId,
      mineId,
      departmentId: user.mine.departmentId,
      raisedBy: user.userId,
      title: title.trim(),
      description: description.trim(),
      category: category.trim() || null,
    });
    setObsId(newObsId);
    mergeObservation(buildDraftObservation({ id: newObsId }));
    return newObsId;
  }, [
    obsId,
    id,
    mineId,
    user.userId,
    user.mine.departmentId,
    item,
    title,
    description,
    category,
    mergeObservation,
    buildDraftObservation,
  ]);

  const runAi = useCallback(async () => {
    if (title.trim().length < 8) return;
    const request = ++aiRequest.current;
    setBusy((b) => b ?? 'ai');
    try {
      const input = {
        title: title.trim(),
        description: description.trim() || null,
        category: category.trim() || null,
        context: item?.prompt ?? null,
      };
      const result = await classifyRisk(input);
      if (request !== aiRequest.current) return; // a newer analysis superseded this one
      const oId = await ensureObservation();
      const analysisId = await saveAiAnalysisOffline({
        inspectionId: id ?? '',
        observationId: oId,
        requestedBy: user.userId ?? '',
        input,
        result,
      });

      if (request !== aiRequest.current) return;
      setAi(result);
      // Advisory: never overwrite a severity the inspector chose themselves.
      const nextRisk = riskTouched ? risk : result.risk;
      if (!riskTouched) setRisk(result.risk);
      setAiAnalysisId(analysisId);
      mergeObservation(
        buildDraftObservation({ id: oId, risk: nextRisk ?? result.risk, aiAnalysisId: analysisId }),
      );
    } catch {
      // AI is optional: classifyRisk already falls back to the labelled on-device heuristic.
    } finally {
      if (request === aiRequest.current) setBusy((b) => (b === 'ai' ? null : b));
    }
  }, [
    id,
    riskTouched,
    risk,
    title,
    description,
    category,
    item,
    ensureObservation,
    user.userId,
    mergeObservation,
    buildDraftObservation,
  ]);

  // Analyse automatically once the title is meaningful; re-run (debounced) when the text changes.
  useEffect(() => {
    const key = [title.trim(), description.trim(), category.trim()].join('|').toLowerCase();
    if (title.trim().length < 8 || key === lastAiKey.current) return;
    const timer = setTimeout(() => {
      lastAiKey.current = key;
      void runAi();
    }, 1200);
    return () => clearTimeout(timer);
  }, [title, description, category, runAi]);

  const proposeCorrectiveAction = useCallback(async () => {
    if (!id || !mineId || !risk) return;
    setBusy('ca');
    setError(null);
    try {
      const oId = await ensureObservation();
      const newCaId = await createCorrectiveActionOffline({
        observationId: oId,
        inspectionId: id,
        mineId,
        title: `Corrective action: ${title.trim()}`,
        description: ai?.recommendations?.join(' ') ?? description.trim(),
        priority: risk === 'critical' ? 'critical' : 'high',
      });
      setCaId(newCaId);
      mergeObservation(buildDraftObservation({ id: oId, correctiveActionId: newCaId }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the corrective action.');
    } finally {
      setBusy(null);
    }
  }, [
    id,
    mineId,
    risk,
    ensureObservation,
    title,
    ai,
    description,
    mergeObservation,
    buildDraftObservation,
  ]);

  const save = useCallback(async () => {
    if (!canSubmitTitle) {
      setError('A title of at least 3 characters is required.');
      return;
    }
    if (evidenceCount === 0) {
      setError('Take at least one photo of the failed item.');
      return;
    }
    if (risk === 'critical' && !(await confirmCritical())) return;
    setBusy('save');
    setError(null);
    try {
      const oId = await ensureObservation();
      const gps =
        location?.status === 'captured' &&
        typeof location.latitude === 'number' &&
        typeof location.longitude === 'number'
          ? { gpsLatitude: location.latitude, gpsLongitude: location.longitude }
          : {};
      await updateObservationOffline({
        inspectionId: id ?? '',
        observationId: oId,
        mineId: mineId ?? '',
        raisedBy: user.userId ?? '',
        inspectionItemId: item && (item.response || item.notes.trim()) ? item.id : null,
        title: title.trim(),
        description: description.trim(),
        category: category.trim() || null,
        risk,
        photoException: null,
        ...gps,
      });
      mergeObservation(
        buildDraftObservation({ id: oId, hasLocation: 'gpsLatitude' in gps || !!existing?.hasLocation }),
      );
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the observation.');
      setBusy(null);
    }
  }, [
    id,
    item,
    mineId,
    user.userId,
    canSubmitTitle,
    ensureObservation,
    title,
    description,
    category,
    risk,
    location,
    evidenceCount,
    existing?.hasLocation,
    mergeObservation,
    buildDraftObservation,
    router,
  ]);

  if (!item) {
    return (
      <Screen>
        <AppHeader title={t('obs.title')} showBack />
        <AppText variant="body" tone="secondary">
          This checklist item could not be found. Go back and try again.
        </AppText>
      </Screen>
    );
  }

  return (
    <Screen padded={false} scroll={false}>
      <View style={styles.headerPad}>
        <AppHeader title={t('obs.title')} subtitle="For a failed check" showBack />
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AppCard style={styles.contextCard}>
          <AppText variant="caption" tone="secondary">
            {item.section.toUpperCase()}
          </AppText>
          <AppText variant="body">{item.prompt}</AppText>
        </AppCard>

        <View style={styles.field}>
          <AppText variant="label" tone="secondary">
            Title
          </AppText>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="e.g. Exposed electrical cable near access route"
            placeholderTextColor={theme.color.textSecondary}
            style={styles.input}
            accessibilityLabel="Observation title"
          />
        </View>

        <View style={styles.field}>
          <AppText variant="label" tone="secondary">
            Description
          </AppText>
          <DictationField
            value={description}
            onChangeText={setDescription}
            placeholder="What did you see? Where exactly? Any immediate action taken?"
            placeholderTextColor={theme.color.textSecondary}
            multiline
            accessibilityLabel="Observation description"
          />
        </View>

        <View style={styles.field}>
          <AppText variant="label" tone="secondary">
            Category
          </AppText>
          <TextInput
            value={category}
            onChangeText={setCategory}
            placeholder="e.g. Electrical Safety"
            placeholderTextColor={theme.color.textSecondary}
            style={styles.input}
            accessibilityLabel="Observation category"
          />
        </View>

        {/* -------- evidence -------- */}
        <View style={styles.section}>
          <SectionHeader
            title={t('obs.evidence')}
            trailing={
              evidenceCount > 0 ? (
                <AppText variant="caption" tone="secondary">
                  {evidenceCount} photo{evidenceCount === 1 ? '' : 's'}
                </AppText>
              ) : undefined
            }
          />
          {mineId && id ? (
            <EvidenceCapture
              inspectionId={id}
              mineId={mineId}
              uploadedBy={user.userId ?? ''}
              observationId={obsId}
              ensureObservation={ensureObservation}
              onCountChange={setEvidenceCount}
              onLocation={setLocation}
              autoOpen={!existing}
            />
          ) : (
            <AppText variant="caption" tone="secondary">
              Evidence capture needs a mine assignment.
            </AppText>
          )}
        </View>

        <View style={styles.field}>
          <AppText variant="label" tone="secondary">Additional remarks</AppText>
          <TextInput value={item.notes} onChangeText={(text) => setNotes(item.id, text)} maxLength={2000} multiline
            placeholder="Controls applied, people notified, or other details"
            placeholderTextColor={theme.color.textSecondary} style={[styles.input, styles.multiline]}
            accessibilityLabel="Additional remarks" />
        </View>

        {/* -------- severity: AI-suggested, inspector-confirmed -------- */}
        <View style={styles.section}>
          <SectionHeader
            title="Severity"
            trailing={
              <AppText variant="caption" tone="secondary">
                {busy === 'ai'
                  ? 'Analysing…'
                  : ai
                    ? `${ai.simulated ? 'Rule-based estimate' : 'AI suggestion'}: ${ai.risk}`
                    : title.trim().length < 8
                      ? 'AI suggests once a title is entered'
                      : ''}
              </AppText>
            }
          />
          <View style={styles.severityRow}>
            {(['low', 'medium', 'high', 'critical'] as const).map((level) => {
              const selected = risk === level;
              const tone = theme.color.status[RISK_TONE[level]];
              return (
                <PressableScale
                  key={level}
                  onPress={() => {
                    setRisk(level);
                    setRiskTouched(true);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Severity ${level}${ai?.risk === level ? ', suggested' : ''}`}
                  style={[
                    styles.severityBtn,
                    selected
                      ? { backgroundColor: tone.tint, borderColor: tone.solid }
                      : { backgroundColor: theme.color.surface, borderColor: theme.color.border },
                  ]}
                >
                  <AppText variant="bodyStrong" color={selected ? tone.text : theme.color.textSecondary}>
                    {level.charAt(0).toUpperCase() + level.slice(1)}
                  </AppText>
                  {ai?.risk === level ? <View style={[styles.suggestDot, { backgroundColor: tone.solid }]} /> : null}
                </PressableScale>
              );
            })}
          </View>
          {ai ? (
            <View style={styles.aiCard}>
              <AppText variant="caption" tone="secondary" style={styles.aiText}>
                {ai.rationale}
              </AppText>
              {ai.recommendations.slice(0, 3).map((r, i) => (
                <View key={i} style={styles.recRow}>
                  <View style={styles.recDot} />
                  <AppText variant="caption" style={styles.flex}>
                    {r}
                  </AppText>
                </View>
              ))}
              <AppText variant="caption" tone="secondary">
                {ai.simulated
                  ? 'AI unavailable: keyword-based estimate. Confirm the severity yourself.'
                  : 'Advisory only. You decide the final severity.'}
              </AppText>
            </View>
          ) : null}
        </View>

        {/* -------- corrective action (high/critical only) -------- */}
        {risk && isHighOrCritical(risk) ? (
          <View style={styles.section}>
            <SectionHeader title="Corrective Action" />
            {caId ? (
              <AppCard style={styles.aiCard}>
                <View style={styles.aiHead}>
                  <StatusBadge label="Proposed" tone="warning" />
                  <StatusBadge
                    label={(risk === 'critical' ? 'critical' : 'high').toUpperCase()}
                    tone={RISK_TONE[risk]}
                  />
                </View>
                <AppText variant="caption" tone="secondary">
                  A draft corrective action was created. Your mine manager assigns an owner and due
                  date in MineX Command.
                </AppText>
              </AppCard>
            ) : (
              <AppCard style={styles.aiCard}>
                <AppText variant="caption" tone="secondary">
                  This is a {risk} risk observation. Propose a corrective action for the mine
                  manager to assign.
                </AppText>
                <AppButton
                  label={busy === 'ca' ? 'Creating...' : 'Propose corrective action'}
                  icon="add"
                  onPress={proposeCorrectiveAction}
                  disabled={busy !== null}
                  style={styles.reRun}
                />
              </AppCard>
            )}
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Icon name="critical" size="sm" color={theme.color.status.critical.text} />
            <AppText variant="caption" color={theme.color.status.critical.text} style={styles.flex}>
              {error}
            </AppText>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing[3] }]}>
        <AppButton
          label={busy === 'save' ? 'Saving...' : 'Save observation'}
          icon="completed"
          size="lg"
          fullWidth
          onPress={save}
          disabled={busy !== null || !canSubmitTitle}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerPad: { paddingHorizontal: theme.spacing[5], paddingTop: theme.spacing[2] },
  content: { padding: theme.spacing[5], gap: theme.spacing[4], paddingBottom: theme.spacing[8] },

  contextCard: { gap: theme.spacing[1], backgroundColor: theme.color.surfaceRaised },
  field: { gap: theme.spacing[2] },
  input: {
    minHeight: theme.control.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
    color: theme.color.textPrimary,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    fontSize: theme.fontSize.md,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },

  section: { gap: theme.spacing[2] },
  aiCard: { gap: theme.spacing[2] },
  severityRow: { flexDirection: 'row', gap: theme.spacing[2] },
  severityBtn: {
    flex: 1,
    minHeight: 52,
    borderWidth: 1.5,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestDot: { position: 'absolute', top: 6, right: 6, width: 6, height: 6, borderRadius: 3 },
  aiHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  aiSourceRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing[1] },
  aiText: { lineHeight: 18 },
  recs: { gap: theme.spacing[2] },
  recRow: { flexDirection: 'row', gap: theme.spacing[2], alignItems: 'flex-start' },
  recDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: theme.color.accent,
    marginTop: 6,
  },
  reRun: { alignSelf: 'flex-start' },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing[2],
    backgroundColor: theme.color.status.critical.tint,
    borderRadius: theme.radius.md,
    padding: theme.spacing[3],
  },

  footer: {
    paddingHorizontal: theme.spacing[5],
    paddingTop: theme.spacing[3],
    borderTopWidth: 1,
    borderTopColor: theme.color.hairline,
    backgroundColor: theme.color.surface,
  },
});
