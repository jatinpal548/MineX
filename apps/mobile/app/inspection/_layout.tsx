import { Redirect, Stack } from 'expo-router';
import { useFieldUser } from '@/hooks/useFieldUser';
import { theme } from '@/lib/theme';
import { InspectionProvider } from '@/features/inspection/InspectionContext';

/**
 * Wraps the whole inspection workflow in one provider so the checklist,
 * observation and review screens share the active draft.
 */
export default function InspectionLayout() {
  const { role, loading } = useFieldUser();
  if (loading) return null;
  if (role !== 'FIELD_INSPECTOR') return <Redirect href="/home" />;
  return (
    <InspectionProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.color.background },
          animation: 'slide_from_right',
        }}
      />
    </InspectionProvider>
  );
}
