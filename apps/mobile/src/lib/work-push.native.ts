import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

const storageKey = (userId: string) => `minex:dispatch-push:${userId}`;
const supported = Constants.executionEnvironment !== 'storeClient';
let registration: Promise<void> | null = null;

export function registerWorkPush(userId: string, openActions: () => void): () => void {
  if (!supported) return () => {};
  let mounted = true;
  let handled: string | undefined;

  function respond(response: Notifications.NotificationResponse | null) {
    if (!mounted || response?.notification.request.content.data.kind !== 'mine-work-offer') return;
    const id = response.notification.request.identifier;
    if (id === handled) return;
    handled = id;
    openActions();
    void Notifications.clearLastNotificationResponseAsync().catch(() => {});
  }

  async function saveToken(requestPermission: boolean) {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('work-offers', {
        name: 'Work offers',
        importance: Notifications.AndroidImportance.HIGH,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
      });
    }
    const existing = await Notifications.getPermissionsAsync();
    const permission = existing.granted || !requestPermission || !existing.canAskAgain
      ? existing : await Notifications.requestPermissionsAsync();
    if (!permission.granted) return;
    const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!mounted || (await supabase.auth.getSession()).data.session?.user.id !== userId) return;
    const old = await AsyncStorage.getItem(storageKey(userId));
    const { error } = await supabase.rpc('set_dispatch_device', { p_token: token, p_enabled: true });
    if (error) return;
    await AsyncStorage.setItem(storageKey(userId), token);
    if (old && old !== token) await supabase.rpc('set_dispatch_device', { p_token: old, p_enabled: false });
  }

  function sync(requestPermission = false) {
    if (registration) return;
    registration = saveToken(requestPermission).catch(() => {}).finally(() => { registration = null; });
  }

  const tap = Notifications.addNotificationResponseReceivedListener(respond);
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') sync();
  });
  void Notifications.getLastNotificationResponseAsync().then(respond).catch(() => {});
  sync(true);
  return () => {
    mounted = false;
    tap.remove();
    app.remove();
  };
}

export async function unregisterWorkPush(userId: string): Promise<void> {
  if (!supported) return;
  await registration;
  const token = await AsyncStorage.getItem(storageKey(userId));
  if (!token) return;
  const { error } = await supabase.rpc('set_dispatch_device', { p_token: token, p_enabled: false });
  if (!error) await AsyncStorage.removeItem(storageKey(userId));
}
