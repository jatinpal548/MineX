import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { theme } from '@/lib/theme';
import { env } from '@/lib/env';
import { getAiServerUrl, normaliseServerUrl, setAiServerUrl, testAiServer } from '@/lib/ai/server';
import { AppButton, AppCard, AppText, SectionHeader } from '@/components/ui';

/** Profile > AI server: point the app at the laptop running the MineX API without a rebuild. */
export function AiServerSettings() {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    void getAiServerUrl().then(setValue);
  }, []);

  async function saveAndTest() {
    const url = normaliseServerUrl(value);
    if (!url) {
      setResult({ ok: false, message: 'Enter an address such as 192.168.1.20:8788 or https://minex.example.com.' });
      return;
    }
    setBusy(true);
    setValue(url);
    await setAiServerUrl(url === env.webApiUrl ? null : url);
    setResult(await testAiServer(url));
    setBusy(false);
  }

  async function reset() {
    await setAiServerUrl(null);
    setValue(env.webApiUrl);
    setResult(null);
  }

  const insecure = value.startsWith('http://');

  return (
    <View style={styles.section}>
      <SectionHeader title="AI server" />
      <AppCard>
        <AppText variant="caption" tone="secondary">
          Used only for AI risk analysis and voice-to-text. Inspections and photos sync directly and keep working without it.
        </AppText>
        <TextInput
          value={value}
          onChangeText={setValue}
          placeholder="192.168.1.20:8788"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          accessibilityLabel="AI server address"
          style={styles.input}
          placeholderTextColor={theme.color.textSecondary}
        />
        {insecure ? (
          <AppText variant="caption" tone="secondary">
            Plain HTTP: use only on a trusted Wi-Fi or hotspot. An https:// address is preferred.
          </AppText>
        ) : null}
        {result ? (
          <AppText
            variant="caption"
            color={result.ok ? theme.color.status.safe.text : theme.color.status.highRisk.text}
            style={styles.result}
          >
            {result.message}
          </AppText>
        ) : null}
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppButton label="Save and test" onPress={saveAndTest} loading={busy} />
          </View>
          {env.webApiUrl ? (
            <View style={styles.flex}>
              <AppButton label="Use default" variant="secondary" onPress={reset} disabled={busy} />
            </View>
          ) : null}
        </View>
      </AppCard>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: theme.spacing[6] },
  input: {
    marginTop: theme.spacing[3],
    marginBottom: theme.spacing[2],
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.color.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing[3],
    fontSize: theme.fontSize.md,
    color: theme.color.textPrimary,
    backgroundColor: theme.color.surfaceRaised,
  },
  result: { marginTop: theme.spacing[2] },
  row: { flexDirection: 'row', gap: theme.spacing[3], marginTop: theme.spacing[3] },
  flex: { flex: 1 },
});
