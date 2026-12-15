import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import type { CorrectiveActionPriority } from '@coalguard/types';
import { AppText } from '@/components/ui';
import { Icon, type IconName } from '@/components/Icon';
import { useFieldUser } from '@/hooks/useFieldUser';
import { useConnectivity } from '@/lib/connectivity';
import { theme } from '@/lib/theme';
import { useSync } from '@/features/inspection/SyncProvider';
import { listInspectionsOffline, loadDraftOffline } from '@/features/inspection/offlineRepo';
import type { InspectionListRow } from '@/features/inspection/repository';
import { listCorrectiveActions, type CorrectiveActionRow } from '@/features/corrective-actions/repository';

const c = theme.color;
const RULE: Record<CorrectiveActionPriority, string> = {
  low: c.status.safe.solid,
  medium: c.status.warning.solid,
  high: c.status.highRisk.solid,
  critical: c.status.critical.solid,
};

function dueLabel(due: string | null): { text: string; late: boolean } {
  if (!due) return { text: 'No due date', late: false };
  const today = new Date(new Date().toDateString()).getTime();
  const d = new Date(`${due}T00:00:00`).getTime();
  const days = Math.round((d - today) / 864e5);
  if (days < 0) return { text: `Overdue ${-days}d`, late: true };
  if (days === 0) return { text: 'Due today', late: true };
  if (days === 1) return { text: 'Due tomorrow', late: false };
  return { text: `Due in ${days}d`, late: false };
}

function shiftOf(date: Date) {
  const h = date.getHours();
  return h >= 6 && h < 14 ? 'Shift A' : h >= 14 && h < 22 ? 'Shift B' : 'Shift C';
}

export default function HomeScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { top, bottom } = useSafeAreaInsets();
  const { userId, mine, refetch, loading, role, displayName, roleLabel } = useFieldUser();
  const { online, resolved } = useConnectivity();
  const { state, summary, authExpired, syncNow, retryFailed } = useSync();
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    userId: string;
    draft?: InspectionListRow;
    actions?: CorrectiveActionRow[];
    actionError?: boolean;
  }>();
  const isInspector = role === 'FIELD_INSPECTOR';

  useEffect(() => {
    if (!userId || !isFocused) return;
    let active = true;
    const patch = (next: Partial<NonNullable<typeof snapshot>>) =>
      active && setSnapshot((prev) => ({ ...(prev?.userId === userId ? prev : { userId }), ...next }));

    if (isInspector) {
      void listInspectionsOffline({ localOnly: resolved && !online, inspectorId: userId })
        .then(async (rows) => {
          const draft = rows.find((row) => row.status === 'in_progress');
          patch({ draft });
          if (online && draft && draft.itemCount === undefined) {
            const detail = await loadDraftOffline(draft.id).catch(() => null);
            if (detail?.inspectorId === userId) {
              patch({ draft: { ...draft, itemCount: detail.items.length, answered: detail.items.filter((i) => i.response).length } });
            }
          }
        })
        .catch(() => patch({ draft: undefined }));
    }
    if (online) {
      void listCorrectiveActions({ assignedToMe: userId })
        .then((rows) => patch({ actions: rows.filter((r) => r.status !== 'verified' && r.status !== 'closed'), actionError: false }))
        .catch(() => patch({ actionError: true }));
    }
    return () => {
      active = false;
    };
  }, [isFocused, isInspector, online, resolved, revision, userId]);

  const current = userId && snapshot?.userId === userId ? snapshot : undefined;
  const draft = current?.draft;
  const actions = useMemo(
    () =>
      [...(current?.actions ?? [])].sort((a, b) => {
        const rank = { critical: 0, high: 1, medium: 2, low: 3 } as const;
        return rank[a.priority] - rank[b.priority] || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9');
      }),
    [current?.actions],
  );
  const total = draft?.itemCount ?? 0;
  const answered = Math.min(draft?.answered ?? 0, total);
  const offline = resolved && !online;
  const now = new Date();
  const dateLine = `${now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · ${shiftOf(now)}`;

  const syncText = authExpired
    ? 'Sign in again to sync'
    : offline
      ? `Offline · ${summary.total} saved on phone`
      : state === 'failed'
        ? `${summary.failed} failed to sync · tap to retry`
        : state === 'syncing'
          ? 'Syncing…'
          : summary.total > 0
            ? `${summary.total} waiting to sync`
            : null;

  const primary = isInspector
    ? draft
      ? { label: 'Resume inspection', icon: 'inspection' as IconName, go: () => router.push(`/inspection/${draft.id}/checklist`) }
      : { label: 'Start inspection', icon: 'add' as IconName, go: () => router.push('/inspection/templates') }
    : actions[0]
      ? { label: 'Open next task', icon: 'tasks' as IconName, go: () => router.push(`/corrective-actions/${actions[0]!.id}`) }
      : { label: 'Report a hazard', icon: 'camera' as IconName, go: () => router.push('/observation/quick') };

  return (
    <View style={styles.screen}>
      {isFocused ? <StatusBar style="light" /> : null}
      <ScrollView
        contentContainerStyle={{ paddingBottom: 96 + bottom }}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => { refetch(); setRevision((v) => v + 1); }} tintColor={c.heroText} />
        }
      >
        {/* ---------- command header ---------- */}
        <View style={[styles.hero, { paddingTop: top + 14 }]}>
          <View style={styles.stripe}>
            <View style={[styles.stripePart, { backgroundColor: c.tricolor.saffron }]} />
            <View style={[styles.stripePart, { backgroundColor: c.tricolor.white }]} />
            <View style={[styles.stripePart, { backgroundColor: c.tricolor.green }]} />
          </View>
          <View style={styles.heroTop}>
            <View style={styles.flex}>
              <AppText variant="label" color={c.accentBright} numberOfLines={1}>
                {mine.mineCode ? `${mine.mineCode} · ` : ''}{mine.mineName}
              </AppText>
              <AppText variant="caption" color={c.heroTextMuted}>{dateLine}</AppText>
            </View>
            <Pressable
              onPress={() => router.push('/alerts')}
              accessibilityRole="button"
              accessibilityLabel="Alerts"
              hitSlop={8}
              style={styles.bell}
            >
              <Icon name="alerts" size="md" color={c.heroText} />
            </Pressable>
          </View>
          <AppText style={styles.name} color={c.heroText} numberOfLines={2}>{displayName}</AppText>
          <AppText variant="caption" color={c.heroTextMuted}>{roleLabel}</AppText>

          <View style={styles.readout} accessibilityRole="summary">
            {isInspector ? (
              <Readout value={draft ? '1' : '0'} label="In progress" />
            ) : null}
            <Readout value={current?.actions ? String(actions.length) : '–'} label="Open tasks" alert={actions.some((a) => dueLabel(a.dueDate).late)} />
            <Readout value={String(actions.filter((a) => a.priority === 'critical' || a.priority === 'high').length)} label="High risk" />
            <Readout value={offline ? 'Off' : String(summary.total)} label={offline ? 'Network' : 'To sync'} last />
          </View>
        </View>

        <View style={styles.body}>
          {syncText ? (
            <Pressable
              disabled={offline || state === 'syncing' || authExpired}
              onPress={() => void (state === 'failed' ? retryFailed() : syncNow())}
              accessibilityRole="button"
              style={[styles.syncLine, state === 'failed' && { borderColor: c.status.critical.solid }]}
            >
              <Icon name={offline ? 'offline' : 'sync'} size="sm" color={state === 'failed' ? c.status.critical.text : c.status.warning.text} />
              <AppText variant="caption" style={styles.flex}>{syncText}</AppText>
            </Pressable>
          ) : null}

          {/* ---------- now ---------- */}
          {isInspector ? (
            <Section title="Now">
              {draft ? (
                <Pressable
                  onPress={() => router.push(`/inspection/${draft.id}/checklist`)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.nowCard, pressed && styles.pressed]}
                >
                  <View style={styles.rowBetween}>
                    <AppText variant="subheading" style={styles.flex} numberOfLines={2}>{draft.templateName ?? draft.title}</AppText>
                    <AppText variant="mono" tone="secondary">{total ? `${answered}/${total}` : ''}</AppText>
                  </View>
                  {total ? (
                    <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: answered }}>
                      <View style={[styles.fill, { width: `${Math.round((answered / total) * 100)}%` }]} />
                    </View>
                  ) : null}
                  <AppText variant="caption" tone="secondary">Draft saved on this phone · tap to continue</AppText>
                </Pressable>
              ) : (
                <AppText variant="body" tone="secondary">No inspection running. Start one below when you reach the site.</AppText>
              )}
            </Section>
          ) : null}

          {/* ---------- task queue ---------- */}
          <Section
            title="Your tasks"
            action={actions.length > 4 ? { label: `All ${actions.length}`, onPress: () => router.push('/actions') } : undefined}
          >
            {actions.length ? (
              actions.slice(0, 4).map((a, i) => {
                const due = dueLabel(a.dueDate);
                return (
                  <Pressable
                    key={a.id}
                    onPress={() => router.push(`/corrective-actions/${a.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`${a.title}, ${a.priority} priority, ${due.text}`}
                    style={({ pressed }) => [styles.task, i > 0 && styles.taskDivider, pressed && styles.pressed]}
                  >
                    <View style={[styles.rule, { backgroundColor: RULE[a.priority] }]} />
                    <View style={styles.flex}>
                      <AppText variant="bodyStrong" numberOfLines={2}>{a.title}</AppText>
                      <AppText variant="caption" color={due.late ? c.status.critical.text : c.textSecondary}>
                        {a.priority.charAt(0).toUpperCase() + a.priority.slice(1)} · {due.text}
                        {a.status === 'submitted' ? ' · awaiting review' : a.status === 'rejected' ? ' · rework needed' : ''}
                      </AppText>
                    </View>
                    <Icon name="chevronRight" size="sm" color={c.textSecondary} />
                  </Pressable>
                );
              })
            ) : (
              <AppText variant="body" tone="secondary" accessibilityLiveRegion="polite">
                {offline
                  ? 'Connect to load your tasks.'
                  : current?.actionError
                    ? 'Could not load tasks. Pull down to retry.'
                    : current?.actions
                      ? 'Nothing assigned to you right now.'
                      : 'Loading tasks…'}
              </AppText>
            )}
          </Section>

          {/* ---------- field tools ---------- */}
          <Section title="Field tools">
            <Tool icon="camera" label="Report a hazard" hint="Photo + location in one step" onPress={() => router.push('/observation/quick')} />
            <Tool icon="warning" label="Urgent report" hint="Alerts the mine manager now" danger onPress={() => router.push({ pathname: '/incident/report', params: { urgent: '1' } })} />
            <Tool icon="clock" label="Attendance & complaints" onPress={() => router.push('/field-services')} last />
          </Section>
        </View>
      </ScrollView>

      {/* ---------- thumb-zone primary action ---------- */}
      <View style={[styles.dock, { paddingBottom: bottom + 10 }]}>
        <Pressable
          onPress={primary.go}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
        >
          <Icon name={primary.icon} size="md" color={c.textInverse} />
          <AppText variant="subheading" color={c.textInverse}>{primary.label}</AppText>
        </Pressable>
      </View>
    </View>
  );
}

function Readout({ value, label, alert, last }: { value: string; label: string; alert?: boolean; last?: boolean }) {
  return (
    <View style={[styles.readoutCell, !last && styles.readoutDivider]}>
      <AppText style={styles.readoutValue} color={alert ? c.tricolor.saffron : c.heroText}>{value}</AppText>
      <AppText variant="caption" color={c.heroTextMuted} numberOfLines={1}>{label}</AppText>
    </View>
  );
}

function Section({ title, action, children }: { title: string; action?: { label: string; onPress: () => void }; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.rowBetween}>
        <AppText variant="label" tone="secondary" accessibilityRole="header">{title.toUpperCase()}</AppText>
        {action ? (
          <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={10}>
            <AppText variant="caption" color={c.brand}>{action.label}</AppText>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Tool({ icon, label, hint, danger, last, onPress }: { icon: IconName; label: string; hint?: string; danger?: boolean; last?: boolean; onPress: () => void }) {
  const color = danger ? c.status.critical.text : c.textPrimary;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.tool, !last && styles.taskDivider, pressed && styles.pressed]}>
      <Icon name={icon} size="md" color={danger ? c.status.critical.text : c.brand} />
      <View style={styles.flex}>
        <AppText variant="bodyStrong" color={color}>{label}</AppText>
        {hint ? <AppText variant="caption" tone="secondary">{hint}</AppText> : null}
      </View>
      <Icon name="chevronRight" size="sm" color={c.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.7 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },

  hero: { backgroundColor: c.hero, paddingHorizontal: 20, paddingBottom: 18 },
  stripe: { position: 'absolute', top: 0, left: 0, right: 0, height: 3, flexDirection: 'row' },
  stripePart: { flex: 1 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  bell: { width: 44, height: 44, marginTop: -8, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 26, lineHeight: 32, fontWeight: '800', marginTop: 18, paddingRight: 4 },

  readout: {
    flexDirection: 'row',
    marginTop: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.heroBorder,
    paddingTop: 12,
  },
  readoutCell: { flex: 1, paddingRight: 8 },
  readoutDivider: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: c.heroBorder, marginRight: 12 },
  readoutValue: { fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },

  body: { paddingHorizontal: 20, paddingTop: 16, gap: 22, width: '100%', maxWidth: 640, alignSelf: 'center' },
  syncLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: c.status.warning.solid,
    borderRadius: theme.radius.md,
    backgroundColor: c.surface,
  },
  section: { gap: 10 },

  nowCard: {
    gap: 10,
    padding: 16,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surface,
  },
  track: { height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: c.brand },

  task: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  taskDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
  rule: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingVertical: 8 },

  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    backgroundColor: c.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.border,
  },
  primary: {
    minHeight: 56,
    borderRadius: theme.radius.md,
    backgroundColor: c.brand,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
});
