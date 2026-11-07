import { Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

/**
 * Screens outside the tab bar (listing details, guided searches, forms, ...), with a back header.
 * Some are public (a listing's page, the guided searches); the ones that need an account wrap
 * themselves in <RequireAuth> (components/AuthGate.tsx), which explains why instead of redirecting.
 * The server checks every protected request on its own, too.
 */
export default function MainLayout() {
  const { isReady } = useAuth();
  const colors = useColors();

  if (!isReady) {
    return (
      <View className="flex-1 items-center justify-center bg-sand">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackTitle: 'Back',
        headerTintColor: colors.primary,
        headerStyle: { backgroundColor: colors.background },
        headerTitleStyle: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: colors.foreground },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
