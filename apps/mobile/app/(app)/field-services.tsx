import { DictationButton } from '@/components/inspection/DictationButton';
import { useCallback, useState } from 'react';
import { Redirect, useFocusEffect } from 'expo-router';
import { ScrollView, StyleSheet, TextInput } from 'react-native';
import { supabase } from '@/lib/supabase';
import { useFieldUser } from '@/hooks/useFieldUser';
import { AppButton, AppCard, AppHeader, AppText, Screen } from '@/components/ui';
import { theme } from '@/lib/theme';

type Attendance = { id: string; work_date: string; check_in_at: string | null; check_out_at: string | null; status: string };
type Complaint = { id: string; title: string; status: string };

export default function FieldServices() {
  const { userId, mine, role, loading } = useFieldUser();
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [attendanceCorrection, setAttendanceCorrection] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!userId) return;
    const [days, reports] = await Promise.all([
      supabase.from('attendance').select('id,work_date,check_in_at,check_out_at,status').eq('profile_id', userId).order('work_date', { ascending: false }).limit(30),
      supabase.from('grievances').select('id,title,status').eq('raised_by_profile_id', userId).order('created_at', { ascending: false }).limit(30),
    ]);
    if (days.error || reports.error) setMessage('Some records could not be loaded. Check your connection.');
    setAttendance(days.data ?? []);
    setComplaints(reports.data ?? []);
  }, [userId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function save(operation: 'in' | 'out' | 'complaint') {
    if (!userId || !mine.mineId || busy) return;
    setBusy(true);
    try {
      if (operation === 'complaint') {
        const { error } = await supabase.from('grievances').insert({
          mine_id: mine.mineId, raised_by_profile_id: userId, title: title.trim(), description: description.trim(),
          category: attendanceCorrection ? 'attendance_correction' : null,
        });
        if (error) throw error;
        setTitle('');
        setDescription('');
        setAttendanceCorrection(false);
        setMessage('Complaint submitted.');
      } else {
        const { data, error } = await supabase.rpc('field_attendance', { p_mine: mine.mineId, p_check_in: operation === 'in' });
        if (error) throw error;
        setMessage(String(data));
      }
      await load();
    } catch {
      setMessage('Could not save. Check your connection and mine access.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return null;
  if (role !== 'WORKER' && role !== 'FIELD_INSPECTOR') return <Redirect href="/home" />;
  return <Screen>
    <AppHeader title="My attendance & complaints" showBack />
    <ScrollView contentContainerStyle={styles.content}>
      {message ? <AppText accessibilityLiveRegion="polite">{message}</AppText> : null}
      <AppCard style={styles.content}>
        <AppText variant="subheading">My attendance</AppText>
        <AppButton label="Check in" disabled={busy} onPress={() => void save('in')} />
        <AppButton label="Check out" disabled={busy} onPress={() => void save('out')} />
        <AppButton label="Request attendance correction" disabled={busy} onPress={() => setAttendanceCorrection(true)} />
        {attendance.map((row) => <AppText key={row.id}>{row.work_date} · {row.check_out_at ? 'Checked out' : row.check_in_at ? 'Checked in' : row.status}</AppText>)}
      </AppCard>
      <AppCard style={styles.content}>
        <AppText variant="subheading">{attendanceCorrection ? 'Attendance correction request' : 'Confidential complaint'}</AppText>
        <TextInput accessibilityLabel="Complaint title" placeholder="Subject" value={title} maxLength={120} onChangeText={setTitle} style={styles.input} />
        <TextInput accessibilityLabel="Complaint details" placeholder="What happened?" value={description} maxLength={2000} multiline onChangeText={setDescription} style={styles.input} />
          <DictationButton onText={(text) => setDescription((current) => [current.trim(), text].filter(Boolean).join('\n').slice(0, 2000))} />
        <AppButton label="Submit complaint" disabled={busy || !title.trim() || !description.trim()} onPress={() => void save('complaint')} />
        {complaints.map((row) => <AppText key={row.id}>{row.title} · {row.status.replaceAll('_', ' ')}</AppText>)}
      </AppCard>
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 16 },
  input: { borderWidth: 1, borderColor: theme.color.border, borderRadius: 8, padding: 12, color: theme.color.textPrimary },
});
