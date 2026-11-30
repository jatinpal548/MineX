import { useEffect } from 'react';
import { Tabs, useRouter } from 'expo-router';
import { Alert, AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@/lib/theme';
import { useI18n } from '@/lib/i18n';
import { Icon, type IconName } from '@/components/Icon';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { registerWorkPush } from '@/lib/work-push';
import { useFieldUser } from '@/hooks/useFieldUser';

function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  return (
    <View style={styles.tabIcon}>
      <Icon
        name={name}
        size="md"
        color={focused ? theme.color.brand : theme.color.textSecondary}
        strokeWidth={focused ? 2.4 : 2}
      />
    </View>
  );
}

export default function AppTabsLayout() {
  const { t } = useI18n();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const userId = session?.user.id;
  const { role } = useFieldUser();

  useEffect(() => {
    if (userId) return registerWorkPush(userId, () => router.navigate('/actions'));
  }, [router, userId]);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase.channel(`work-offer-notifications-${userId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}`,
      }, ({ new: notification }) => {
        const isOffer = notification.title === 'New work offer';
        const isAssignment = notification.title === 'Corrective action assigned to you';
        if ((!isOffer && !isAssignment) || AppState.currentState !== 'active') return;
        Alert.alert(isOffer ? 'New work offer' : 'New assignment', typeof notification.body === 'string' ? notification.body : 'An action is available.', [
          { text: 'Later', style: 'cancel' },
          { text: isOffer ? 'View offer' : 'View assignment', onPress: () => router.navigate('/actions') },
        ]);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [router, userId]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.color.brand,
        tabBarInactiveTintColor: theme.color.textSecondary,
        tabBarStyle: {
          backgroundColor: theme.color.background,
          borderTopColor: theme.color.border,
          borderTopWidth: 1,
          // base bar height + whatever the device reserves at the bottom
          height: 58 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom > 0 ? insets.bottom : 8,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '600',
          letterSpacing: 0.3,
        },
        sceneStyle: { backgroundColor: theme.color.background },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: t('tab.home'),
          tabBarIcon: ({ focused }) => <TabIcon name="home" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="inspections"
        options={{
          title: t('tab.inspections'),
          href: role === 'FIELD_INSPECTOR' ? undefined : null,
          tabBarIcon: ({ focused }) => <TabIcon name="inspection" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="actions"
        options={{
          title: t('tab.actions'),
          tabBarIcon: ({ focused }) => <TabIcon name="completed" focused={focused} />,
        }}
      />
      <Tabs.Screen name="alerts" options={{ href: null }} />
      <Tabs.Screen name="field-services" options={{ href: null }} />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('tab.profile'),
          tabBarIcon: ({ focused }) => <TabIcon name="profile" focused={focused} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabIcon: { alignItems: 'center', justifyContent: 'center', gap: 6, width: 48 },
});
