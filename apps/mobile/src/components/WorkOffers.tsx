import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useConnectivity } from '@/lib/connectivity';
import { supabase } from '@/lib/supabase';
import { theme } from '@/lib/theme';
import { AppButton, AppCard, AppText } from '@/components/ui';
import {
  acceptWorkOffer, declineWorkOffer, getWorkAvailability, listWorkOffers, type WorkOffer,
} from '@/features/corrective-actions/repository';

export function WorkOffers({ userId, onAccepted }: { userId: string; onAccepted: () => void }) {
  const focused = useIsFocused();
  const { online } = useConnectivity();
  const [offers, setOffers] = useState<WorkOffer[]>([]);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const [nextOffers, nextAvailability] = await Promise.all([
        listWorkOffers(), getWorkAvailability(),
      ]);
      setOffers(nextOffers);
      setAvailable(nextAvailability);
      setIssue(null);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Could not load work offers.');
    }
  }, []);

  useEffect(() => {
    if (!online || !focused) return;
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 15_000);
    const channel = supabase.channel(`work-offers-list-${userId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}`,
      }, ({ new: notification }) => {
        if (notification.title === 'New work offer') void refresh();
      })
      .subscribe();
    return () => {
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [focused, online, refresh, userId]);

  async function setAvailability(value: boolean) {
    if (!online || pending) return;
    setPending('availability');
    try {
      setAvailable(await getWorkAvailability(value));
      await refresh();
    } catch (error) {
      Alert.alert('Availability could not be updated', error instanceof Error ? error.message : undefined);
    } finally {
      setPending(null);
    }
  }

  async function accept(id: string) {
    if (!online || pending) return;
    setPending(id);
    try {
      const outcome = await acceptWorkOffer(id);
      if (outcome === 'accepted') {
        setOffers((previous) => previous.filter((offer) => offer.id !== id));
        onAccepted();
      } else {
        Alert.alert(outcome === 'busy' ? 'You are unavailable' : 'Offer is no longer available',
          outcome === 'busy' ? 'Finish your active assignment or turn on availability.' :
            'Another worker may have accepted it, or the offer may have expired.');
      }
      await refresh();
    } catch (error) {
      Alert.alert('Could not accept work', error instanceof Error ? error.message : undefined);
    } finally {
      setPending(null);
    }
  }

  async function decline(id: string) {
    if (!online || pending) return;
    setPending(`decline-${id}`);
    try {
      const declined = await declineWorkOffer(id);
      if (declined) setOffers((previous) => previous.filter((offer) => offer.id !== id));
      else Alert.alert('Offer is no longer available');
      await refresh();
    } catch (error) {
      Alert.alert('Could not decline work', error instanceof Error ? error.message : undefined);
    } finally {
      setPending(null);
    }
  }

  if (!online || (available === null && !issue)) return null;

  return (
    <View style={styles.group}>
      {available !== null ? (
        <AppCard style={styles.group}>
          <View style={styles.row}>
            <AppText variant="subheading" style={styles.flex}>Available for work</AppText>
            <Switch accessibilityLabel="Available for work" value={available} disabled={pending !== null}
              onValueChange={(value) => { void setAvailability(value); }}
              trackColor={{ true: theme.color.brand }} />
          </View>
          <AppText variant="caption" tone="secondary">
            New offers appear here when you are available and have no active assignment.
          </AppText>
        </AppCard>
      ) : null}
      {issue ? <AppText variant="caption" tone="secondary" accessibilityLiveRegion="polite">{issue}</AppText> : null}
      {offers.length > 0 ? <AppText variant="heading" accessibilityRole="header">Work offers</AppText> : null}
      {offers.map((offer) => (
        <AppCard key={offer.id} style={styles.group}>
          <AppText variant="bodyStrong">{offer.title}</AppText>
          {offer.due_date ? <AppText variant="caption" tone="secondary">Due {offer.due_date}</AppText> : null}
          <AppText variant="caption" tone="secondary">
            Expires {new Date(offer.expires_at).toLocaleString()}
          </AppText>
          <View style={styles.row}>
            <AppButton label="Accept work" loading={pending === offer.id} disabled={pending !== null}
              onPress={() => { void accept(offer.id); }} />
            <AppButton label="Decline" variant="secondary" loading={pending === `decline-${offer.id}`}
              disabled={pending !== null} onPress={() => { void decline(offer.id); }} />
          </View>
        </AppCard>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: theme.spacing[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing[2] },
  flex: { flex: 1 },
});
