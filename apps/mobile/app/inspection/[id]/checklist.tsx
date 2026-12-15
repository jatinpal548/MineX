import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { theme } from '@/lib/theme';
import { useI18n } from '@/lib/i18n';
import { formatClock } from '@/lib/datetime';
import {
  AppHeader,
  AppText,
  AppButton,
  AppCard,
  StatusBadge,
  ConnectivityBadge,
  ErrorState,
  Skeleton,
  IconButton,
} from '@/components/ui';
import { Icon } from '@/components/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { useInspection } from '@/features/inspection/InspectionContext';
import { deleteDraftOffline, saveResponsesOffline } from '@/features/inspection/offlineRepo';
import { SyncBadge } from '@/components/inspection/SyncBadge';
import {
  applicableItems,
  computeProgress,
  type ChecklistResponse,
  type DraftChecklistItem,
} from '@/features/inspection/types';

const RESPONSES: {
  value: ChecklistResponse;
  label: string;
  icon: 'pass' | 'fail' | 'na';
  tone: 'safe' | 'highRisk' | 'neutral';
}[] = [
  { value: 'ok', label: 'Pass', icon: 'pass', tone: 'safe' },
  { value: 'not_ok', label: 'Fail', icon: 'fail', tone: 'highRisk' },
  { value: 'na', label: 'N/A', icon: 'na', tone: 'neutral' },
];

export default function ChecklistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [active, setActive] = useState(0);
  const listRef = useRef<ScrollView>(null);
  const { t } = useI18n();
  const { draft, loading, saving, error, load, setResponse, setNotes, saveProgress } =
    useInspection();
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [deleting, setDeleting] = useState(false);

  // load (or reload) this inspection
  useEffect(() => {
    if (id && draft?.id !== id) void load(id);
  }, [id, draft?.id, load]);

  // best-effort save on unmount so a back-swipe never loses answers
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(
    () => () => {
      const d = draftRef.current;
      if (d && d.status === 'in_progress') {
        void saveResponsesOffline(d.id, d.items).catch(() => {});
      }
    },
    [],
  );

  const sections = useMemo(() => {
    const grouped = new Map<string, DraftChecklistItem[]>();
    for (const item of applicableItems(draft?.items ?? [])) {
      const group = grouped.get(item.section) ?? [];
      group.push(item);
      grouped.set(item.section, group);
    }
    return [...grouped];
  }, [draft?.items]);

  const progress = useMemo(() => computeProgress(draft?.items ?? []), [draft?.items]);
  useEffect(() => {
    if (!draft || draft.status !== 'in_progress') return;
    const timer = setTimeout(() => {
      void saveResponsesOffline(draft.id, draft.items).then(() => setLastSavedAt(new Date())).catch(() => {});
    }, 650);
    return () => clearTimeout(timer);
  }, [draft]);

  // If this inspection is no longer an editable draft, leave the checklist for
  // its detail view. This MUST run as an effect - calling router.replace during
  // render triggers "Cannot update a component while rendering a different one".
  const notEditable = !!draft && draft.status !== 'in_progress';
  useEffect(() => {
    if (notEditable && draft) router.replace(`/inspection/${draft.id}/detail`);
  }, [notEditable, draft, router]);

  const onReview = useCallback(async () => {
    const ok = await saveProgress();
    if (ok) setLastSavedAt(new Date());
    if (ok && id) router.push(`/inspection/${id}/review`);
  }, [saveProgress, router, id]);

  const onSave = useCallback(async () => {
    const ok = await saveProgress();
    if (ok) setLastSavedAt(new Date());
    return ok;
  }, [saveProgress]);

  const onSaveExit = useCallback(async () => {
    if (await onSave()) router.replace('/inspections');
  }, [onSave, router]);

  const onDelete = useCallback(() => {
    Alert.alert(t('delete.title'), t('delete.body'), [
      { text: t('action.cancel'), style: 'cancel' },
      {
        text: t('action.delete'),
        style: 'destructive',
        onPress: async () => {
          if (!id) return;
          setDeleting(true);
          try {
            await deleteDraftOffline(id);
            router.replace('/inspections');
          } catch (e) {
            setDeleting(false);
            Alert.alert(
              t('state.error'),
              e instanceof Error ? e.message : 'Could not delete the inspection.',
            );
          }
        },
      },
    ]);
  }, [id, router, t]);

  const goToObservation = useCallback(
    (itemId: string) => {
      if (!id) return;
      router.push({ pathname: '/inspection/[id]/observation', params: { id, itemId } });
    },
    [router, id],
  );

  const onRespond = useCallback((itemId: string, response: ChecklistResponse) => {
    setResponse(itemId, response);
    if (response === 'not_ok') goToObservation(itemId);
  }, [setResponse, goToObservation]);

  /* --------------------------- loading / error --------------------------- */

  if (loading || (!draft && !error)) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <AppHeader title="Inspection" showBack />
        </View>
        <View style={styles.statePad}>
          <Skeleton height={64} />
          <Skeleton height={140} />
          <Skeleton height={140} />
        </View>
      </SafeAreaView>
    );
  }

  if (error || !draft) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <AppHeader title="Inspection" showBack />
        </View>
        <View style={styles.statePad}>
          <ErrorState
            title="Couldn't open the inspection"
            message={error ?? 'The inspection could not be loaded.'}
            onRetry={() => id && load(id)}
          />
        </View>
      </SafeAreaView>
    );
  }

  if (draft.status !== 'in_progress') {
    // the effect above navigates to the detail view; render nothing meanwhile
    return null;
  }

  const pct = progress.total ? Math.round((progress.answered / progress.total) * 100) : 0;
  const current = Math.min(active, Math.max(sections.length - 1, 0));
  const [sectionName, sectionItems] = sections[current] ?? ['', []];
  const isLast = current >= sections.length - 1;
  const goTo = (index: number) => {
    setActive(index);
    listRef.current?.scrollTo({ y: 0, animated: false });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding" enabled={Platform.OS === 'ios'}>
        {/* ---------- header: title, overall progress, save state ---------- */}
        <View style={styles.header}>
          <AppHeader
            title={draft.templateName}
            showBack
            right={
              <View style={styles.headerRight}>
                <SyncBadge />
                <IconButton icon="remove" accessibilityLabel={t('action.deleteDraft')} onPress={onDelete} disabled={deleting} />
              </View>
            }
          />
          <View style={styles.overallRow}>
            <AppText variant="mono" tone="secondary">
              {progress.answered}/{progress.total} checked
              {progress.failed ? ` · ${progress.failed} failed` : ''}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {saving ? 'Saving…' : lastSavedAt ? `Saved ${formatClock(lastSavedAt)}` : 'Draft on phone'}
            </AppText>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>

          {/* section rail */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
            {sections.map(([name, items], index) => {
              const done = items.filter((i) => i.response).length;
              const failed = items.some((i) => i.response === 'not_ok');
              const complete = done === items.length;
              const selected = index === current;
              const bar = failed
                ? theme.color.status.highRisk.solid
                : complete
                  ? theme.color.brand
                  : done
                    ? theme.color.status.warning.solid
                    : theme.color.border;
              return (
                <PressableScale
                  key={name}
                  onPress={() => goTo(index)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${name}, ${done} of ${items.length} answered${failed ? ', has failures' : ''}`}
                  style={[styles.railTab, selected && styles.railTabActive]}
                >
                  <AppText variant="bodyStrong" numberOfLines={1} color={selected ? theme.color.textPrimary : theme.color.textSecondary}>
                    {name}
                  </AppText>
                  <AppText variant="mono" tone="secondary">{done}/{items.length}</AppText>
                  <View style={[styles.railBar, { backgroundColor: bar }]} />
                </PressableScale>
              );
            })}
          </ScrollView>
        </View>

        {/* ---------- one section at a time ---------- */}
        <ScrollView
          ref={listRef}
          style={styles.list}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <AppText variant="label" tone="secondary">
            SECTION {current + 1} OF {sections.length}
          </AppText>
          <AppText variant="heading" style={styles.sectionTitle}>{sectionName}</AppText>
          {sectionItems.map((item, index) => (
            <ChecklistItemCard
              key={item.id}
              item={item}
              index={index}
              onRespond={onRespond}
              onNotes={setNotes}
              onObservation={goToObservation}
            />
          ))}
        </ScrollView>

        {/* ---------- footer ---------- */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing[3] }]}>
          {progress.mandatoryRemaining > 0 && isLast ? (
            <AppText variant="caption" color={theme.color.status.warning.text} numberOfLines={1}>
              {t('checklist.requiredRemaining', { n: progress.mandatoryRemaining })}
            </AppText>
          ) : null}
          <View style={styles.footerRow}>
            <View style={styles.footerSmall}>
              <AppButton
                label={current > 0 ? 'Back' : t('action.saveExit')}
                variant="secondary"
                size="lg"
                fullWidth
                onPress={current > 0 ? () => goTo(current - 1) : onSaveExit}
                disabled={saving || deleting}
              />
            </View>
            <View style={styles.footerBtn}>
              <AppButton
                label={isLast ? 'Review & submit' : `Next: ${sections[current + 1]?.[0] ?? ''}`}
                size="lg"
                icon="chevronRight"
                fullWidth
                onPress={isLast ? onReview : () => goTo(current + 1)}
                disabled={saving || deleting || (isLast && progress.answered === 0)}
              />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/* ------------------------------ item ------------------------------ */

const ChecklistItemCard = memo(function ChecklistItemCard({
  item,
  index,
  onRespond,
  onNotes,
  onObservation,
}: {
  item: DraftChecklistItem;
  index: number;
  onRespond: (itemId: string, r: ChecklistResponse) => void;
  onNotes: (itemId: string, n: string) => void;
  onObservation: (itemId: string) => void;
}) {
  const [showNote, setShowNote] = useState(!!item.notes);
  const status = item.response
    ? theme.color.status[RESPONSES.find((r) => r.value === item.response)!.tone]
    : null;
  return (
    <View style={[styles.item, { borderLeftColor: status ? status.solid : theme.color.border }]}>
      <View style={styles.itemHead}>
        <AppText variant="mono" tone="secondary">{String(index + 1).padStart(2, '0')}</AppText>
        {item.isMandatory ? <AppText variant="caption" tone="secondary">Required</AppText> : null}
      </View>
      <AppText variant="bodyStrong" style={styles.prompt}>{item.prompt}</AppText>
      {item.guidance ? (
        <AppText variant="caption" tone="secondary">{item.guidance}</AppText>
      ) : null}

      <View style={styles.switch} accessibilityRole="radiogroup">
        {RESPONSES.map((r, i) => {
          const selected = item.response === r.value;
          const dimmed = !!item.response && !selected;
          const c = theme.color.status[r.tone];
          return (
            <PressableScale
              key={r.value}
              onPress={() => onRespond(item.id, r.value)}
              accessibilityRole="radio"
              accessibilityLabel={r.label}
              accessibilityState={{ selected }}
              style={[
                styles.segment,
                r.value === 'na' && styles.segmentNarrow,
                i > 0 && styles.segmentDivider,
                selected ? { backgroundColor: c.solid } : null,
                dimmed ? styles.segmentDimmed : null,
              ]}
            >
              <Icon name={r.icon} size="sm" color={selected ? theme.color.textInverse : c.solid} strokeWidth={2.6} />
              <AppText style={styles.segmentLabel} color={selected ? theme.color.textInverse : theme.color.textPrimary}>
                {r.label}
              </AppText>
            </PressableScale>
          );
        })}
      </View>

      {item.response === 'not_ok' ? (
        <PressableScale
          onPress={() => onObservation(item.id)}
          accessibilityRole="button"
          style={[styles.finding, item.observationId ? styles.findingDone : null]}
        >
          <Icon
            name={item.observationId ? 'completed' : 'camera'}
            size="sm"
            color={item.observationId ? theme.color.status.safe.text : theme.color.status.highRisk.text}
          />
          <AppText variant="bodyStrong" style={styles.flex}
            color={item.observationId ? theme.color.textPrimary : theme.color.status.highRisk.text}>
            {item.observationId ? 'Finding recorded · edit' : 'Record finding with photo'}
          </AppText>
          <Icon name="chevronRight" size="sm" color={theme.color.textSecondary} />
        </PressableScale>
      ) : null}

      {showNote ? (
        <TextInput
          value={item.notes}
          onChangeText={(n) => onNotes(item.id, n)}
          placeholder="Note (optional)"
          placeholderTextColor={theme.color.textSecondary}
          multiline
          style={styles.notesInput}
          accessibilityLabel={`Note for ${item.prompt}`}
        />
      ) : (
        <PressableScale onPress={() => setShowNote(true)} accessibilityRole="button" style={styles.addNote}>
          <AppText variant="caption" color={theme.color.brand}>+ Add note</AppText>
        </PressableScale>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.color.background },
  flex: { flex: 1 },
  statePad: { padding: theme.spacing[5], gap: theme.spacing[3] },

  header: {
    paddingHorizontal: theme.spacing[5],
    paddingTop: theme.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: theme.color.hairline,
    gap: theme.spacing[2],
    backgroundColor: theme.color.background,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing[1] },
  overallRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: theme.color.surfaceRaised, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: theme.color.brand },

  rail: { gap: theme.spacing[1], paddingTop: theme.spacing[1] },
  railTab: { minWidth: 96, maxWidth: 180, paddingHorizontal: theme.spacing[3], paddingTop: theme.spacing[2], paddingBottom: theme.spacing[2] + 4, gap: 2 },
  railTabActive: { backgroundColor: theme.color.surfaceRaised, borderTopLeftRadius: theme.radius.md, borderTopRightRadius: theme.radius.md },
  railBar: { position: 'absolute', left: theme.spacing[3], right: theme.spacing[3], bottom: 0, height: 3, borderRadius: 2 },

  list: { flex: 1 },
  listContent: { padding: theme.spacing[5], gap: theme.spacing[3], paddingBottom: theme.spacing[8] },
  sectionTitle: { marginBottom: theme.spacing[1] },

  item: {
    gap: theme.spacing[2],
    padding: theme.spacing[4],
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    borderLeftWidth: 4,
  },
  itemHead: { flexDirection: 'row', justifyContent: 'space-between' },
  prompt: { lineHeight: 23 },
  switch: {
    flexDirection: 'row',
    marginTop: theme.spacing[1],
    minHeight: 56,
    borderRadius: theme.radius.md,
    borderWidth: 1.5,
    borderColor: theme.color.borderStrong,
    backgroundColor: theme.color.surface,
    overflow: 'hidden',
  },
  segment: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  segmentNarrow: { flex: 0.8 },
  segmentDivider: { borderLeftWidth: 1, borderLeftColor: theme.color.borderStrong },
  segmentDimmed: { opacity: 0.45 },
  segmentLabel: { fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },
  finding: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing[2],
    minHeight: 48,
    paddingHorizontal: theme.spacing[3],
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.status.highRisk.tint,
  },
  findingDone: { backgroundColor: theme.color.surfaceRaised },
  notesInput: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: theme.color.border,
    borderRadius: theme.radius.md,
    padding: theme.spacing[3],
    color: theme.color.textPrimary,
    fontSize: theme.fontSize.md,
    textAlignVertical: 'top',
  },
  addNote: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },

  footer: {
    paddingHorizontal: theme.spacing[5],
    paddingTop: theme.spacing[3],
    borderTopWidth: 1,
    borderTopColor: theme.color.hairline,
    backgroundColor: theme.color.background,
    gap: theme.spacing[2],
  },
  footerRow: { flexDirection: 'row', gap: theme.spacing[3] },
  footerSmall: { flex: 2 },
  footerBtn: { flex: 3 },
});
