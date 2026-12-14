import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path } from 'react-native-svg';
import type { CorrectiveActionPriority } from '@coalguard/types';
import { AppText } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { useFieldUser } from '@/hooks/useFieldUser';
import { useConnectivity } from '@/lib/connectivity';
import { useI18n } from '@/lib/i18n';
import { theme, type StatusTone } from '@/lib/theme';
import { useSync } from '@/features/inspection/SyncProvider';
import { listInspectionsOffline, loadDraftOffline } from '@/features/inspection/offlineRepo';
import type { InspectionListRow } from '@/features/inspection/repository';
import { listCorrectiveActions, type CorrectiveActionRow } from '@/features/corrective-actions/repository';

const c = theme.color;
const priority: Record<CorrectiveActionPriority, StatusTone> = {
  low: 'safe', medium: 'warning', high: 'critical', critical: 'critical',
};

export default function HomeScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { t } = useI18n();
  const { top } = useSafeAreaInsets();
  const { userId, mine, refetch, loading, role } = useFieldUser();
  const { online, resolved } = useConnectivity();
  const { state, summary, authExpired, syncNow, retryFailed } = useSync();
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    userId: string;
    draft?: InspectionListRow;
    actions?: CorrectiveActionRow[];
    actionError?: boolean;
  }>();

  useEffect(() => {
    if (!userId || !isFocused) return;
    let active = true;
    if (role === 'FIELD_INSPECTOR') void listInspectionsOffline({ localOnly: resolved && !online, inspectorId: userId }).then(async (rows) => {
      const draft = rows.find((row) => row.status === 'in_progress');
      if (active) setSnapshot((prev) => ({
        ...(prev?.userId === userId ? prev : { userId }),
        draft,
      }));
      if (active && online && draft && draft.itemCount === undefined) {
        const detail = await loadDraftOffline(draft.id).catch(() => null);
        if (active && detail?.inspectorId === userId) setSnapshot((prev) => ({
          ...(prev?.userId === userId ? prev : { userId }),
          draft: { ...draft, itemCount: detail.items.length, answered: detail.items.filter((item) => item.response).length },
        }));
      }
    }).catch(() => {
      if (active) setSnapshot((prev) => ({
        ...(prev?.userId === userId ? prev : { userId }), draft: undefined,
      }));
    });

    if (online) {
      void listCorrectiveActions({ assignedToMe: userId }).then((rows) => {
        if (active) setSnapshot((prev) => ({
          ...(prev?.userId === userId ? prev : { userId }),
          actions: rows.filter((row) => row.status !== 'verified' && row.status !== 'closed').slice(0, 2),
          actionError: false,
        }));
      }).catch(() => {
        if (active) setSnapshot((prev) => ({
          ...(prev?.userId === userId ? prev : { userId }), actionError: true,
        }));
      });
    }
    return () => { active = false; };
  }, [isFocused, online, resolved, revision, role, userId]);

  const current = userId && snapshot?.userId === userId ? snapshot : undefined;
  const draft = current?.draft;
  const actions = current?.actions;
  const total = draft?.itemCount ?? 0;
  const answered = Math.min(draft?.answered ?? 0, total);
  const segments = Math.min(total, 16);
  const offline = resolved && !online;
  const showSync = offline || state !== 'idle' || authExpired;
  const syncTitle = authExpired ? 'Sign in to sync' : offline ? 'Offline mode' :
    state === 'failed' ? 'Sync needs attention' : state === 'syncing' ? 'Syncing' : 'Sync pending';
  const syncTone = state === 'failed' ? c.status.critical : c.status.warning;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { refetch(); setRevision((value) => value + 1); }} />}>
      {isFocused ? <StatusBar style="light" /> : null}
      <View style={[styles.masthead, { paddingTop: top + 16 }]}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 420 116" preserveAspectRatio="xMidYMid slice">
            {Array.from({ length: 9 }, (_, i) => (
              <Path key={i} d={`M -32 ${24 + i * 12} C 67 ${146 + i * 7}, 121 ${-54 + i * 14}, 222 ${11 + i * 11} S 355 ${121 + i * 9}, 452 ${6 + i * 11}`}
                stroke={i % 3 === 0 ? '#9ba876' : '#5f936c'} strokeOpacity={0.55} strokeWidth={0.7} fill="none" />
            ))}
          </Svg>
        </View>
        <AppText variant="title" color={c.textInverse} style={styles.wordmark}>MineX Field</AppText>
        <View style={styles.mine}>
          <Icon name="mine" size="sm" color={c.textInverse} />
          <AppText variant="caption" color={c.textInverse} numberOfLines={2} style={styles.mineLabel}>{mine.mineName}</AppText>
        </View>
      </View>

      <View style={styles.content}>
        {showSync ? (
          <Pressable disabled={offline || state === 'syncing' || authExpired}
            onPress={() => { void (state === 'failed' ? retryFailed() : syncNow()); }}
            accessibilityRole="button" style={[styles.sync, { backgroundColor: syncTone.tint, borderColor: syncTone.solid }]}>
            <View style={styles.syncIcon}><Icon name={offline ? 'offline' : 'sync'} size="lg" color={syncTone.text} /></View>
            <View style={styles.flex}>
              <AppText variant="subheading">{syncTitle}</AppText>
              <AppText variant="caption">
                {summary.failed > 0 ? `${summary.failed} failed · Tap to retry` :
                  `${summary.total} ${summary.total === 1 ? 'record' : 'records'} queued`}
              </AppText>
            </View>
          </Pressable>
        ) : null}

        {role === 'FIELD_INSPECTOR' ? <>
        <AppText accessibilityRole="header" style={styles.heading}>{t('tab.inspections')}</AppText>
        <Pressable accessibilityRole="button" onPress={() => router.push('/inspection/templates')} style={({ pressed }) => [styles.button, styles.primary, pressed && styles.pressed]}>
          <Icon name="inspection" size="lg" color={c.textInverse} />
          <AppText variant="subheading" color={c.textInverse}>{t('action.startInspection')}</AppText>
        </Pressable>
        </> : null}
        <Pressable accessibilityRole="button" onPress={() => router.push('/observation/quick')} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
          <Icon name="camera" size="lg" color={c.brand} />
          <AppText variant="subheading" color={c.brand}>{t('obs.quick')}</AppText>
        </Pressable>

        {role === 'FIELD_INSPECTOR' && draft ? (
          <View style={styles.draft}>
            <View style={styles.row}>
              <View style={styles.rowIcon}><Icon name="inspection" size="lg" color={c.brand} /></View>
              <View style={styles.flex}>
                <AppText variant="subheading">{draft.templateName ?? draft.title}</AppText>
                {total > 0 ? (
                  <>
                    <AppText variant="caption" tone="secondary">{answered} of {total} checks</AppText>
                    <View style={styles.segments} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: answered }}>
                      {Array.from({ length: segments }, (_, i) => (
                        <View key={i} style={[styles.segment, i < Math.round(answered / total * segments) && styles.segmentFilled]} />
                      ))}
                    </View>
                  </>
                ) : null}
              </View>
            </View>
            <Pressable accessibilityRole="button" onPress={() => router.push(`/inspection/${draft.id}/checklist`)} style={({ pressed }) => [styles.resume, pressed && styles.pressed]}>
              <AppText variant="bodyStrong" color={c.brand}>Resume inspection</AppText>
              <Icon name="chevronRight" color={c.brand} />
            </Pressable>
          </View>
        ) : null}

        <AppText accessibilityRole="header" style={styles.heading}>Assigned actions</AppText>
        {actions?.length ? actions.map((action) => {
          const tone = c.status[priority[action.priority]];
          return (
            <Pressable accessibilityRole="button" key={action.id} onPress={() => router.push(`/corrective-actions/${action.id}`)} style={({ pressed }) => [styles.row, styles.action, pressed && styles.pressed]}>
              <View style={styles.rowIcon}><Icon name={action.priority === 'critical' || action.priority === 'high' ? 'scope' : 'equipment'} size="lg" color={tone.text} /></View>
              <View style={styles.flex}>
                <AppText variant="bodyStrong">{action.title}</AppText>
                <View style={styles.metadata}>
                  <AppText variant="caption" color={tone.text} style={[styles.priority, { backgroundColor: tone.tint }]}>{action.priority} priority</AppText>
                  {action.mineName ? <AppText variant="caption" tone="secondary">{action.mineName}</AppText> : null}
                </View>
              </View>
              <Icon name="chevronRight" color={c.textSecondary} />
            </Pressable>
          );
        }) : <AppText variant="caption" tone="secondary" accessibilityLiveRegion="polite">{offline ? 'Connect to load assigned actions.' : current?.actionError ? 'Could not load actions. Pull down to retry.' : actions ? 'No open actions assigned to you.' : 'Loading assigned actions…'}</AppText>}

        <View style={styles.utility}>
          <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/incident/report', params: { urgent: '1' } })} style={styles.utilityLink}><AppText variant="bodyStrong" color={c.status.critical.text}>Urgent report</AppText></Pressable>
          {(role === 'FIELD_INSPECTOR' || role === 'WORKER') ? <Pressable accessibilityRole="button" onPress={() => router.push('/field-services')} style={styles.utilityLink}><AppText variant="caption" color={c.brand}>My attendance & complaints</AppText></Pressable> : null}
          <Pressable accessibilityRole="button" onPress={() => router.push('/incident')} style={styles.utilityLink}><AppText variant="caption" color={c.brand}>{t('action.reportIncident')}</AppText></Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push('/alerts')} style={styles.utilityLink}><AppText variant="caption" color={c.brand}>{t('tab.alerts')}</AppText></Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  scrollContent: { flexGrow: 1 },
  masthead: { backgroundColor: c.hero, minHeight: 96, overflow: 'hidden', paddingHorizontal: 16, paddingBottom: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  wordmark: { letterSpacing: -0.8, flexShrink: 0 },
  mine: { flexDirection: 'row', alignItems: 'center', gap: 7, borderColor: '#b8c7b2', borderWidth: 1, borderRadius: 7, padding: 8, maxWidth: '100%', flexShrink: 1 },
  mineLabel: { flexShrink: 1, fontWeight: '700' },
  content: { paddingHorizontal: 14, paddingTop: 15, paddingBottom: 20, gap: 13, width: '100%', maxWidth: 640, alignSelf: 'center' },
  sync: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  syncIcon: { paddingRight: 10, borderRightWidth: 1, borderRightColor: c.status.warning.solid },
  flex: { flex: 1, minWidth: 0 },
  heading: { fontSize: 26, fontWeight: '800', letterSpacing: -0.7, marginTop: 5 },
  button: { minHeight: 50, borderRadius: 10, borderWidth: 1, borderColor: c.brand, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', gap: 11, justifyContent: 'center', alignItems: 'center' },
  primary: { backgroundColor: c.brand, minHeight: 55 },
  pressed: { opacity: 0.72 },
  draft: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: 10, marginTop: 6, paddingHorizontal: 13 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 12 },
  rowIcon: { width: 45, minHeight: 43, justifyContent: 'center', borderRightWidth: 1, borderRightColor: c.border, flexShrink: 0 },
  segments: { flexDirection: 'row', gap: 3, marginTop: 10 },
  segment: { flex: 1, height: 12, borderRadius: 3, backgroundColor: c.border },
  segmentFilled: { backgroundColor: c.brand },
  resume: { flexDirection: 'row', minHeight: 48, gap: 8, justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: c.border },
  action: { borderBottomWidth: 1, borderBottomColor: c.border },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 5 },
  priority: { textTransform: 'capitalize', paddingHorizontal: 7, paddingVertical: 1, borderRadius: 7, fontWeight: '600' },
  utility: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  utilityLink: { minHeight: 44, justifyContent: 'center' },
});
