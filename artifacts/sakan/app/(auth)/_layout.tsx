import { Redirect, Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

/**
 * Wrapper around the login and register screens (the "(auth)" group).
 * If you are ALREADY logged in, it skips these screens and sends you to the tabs.
 */
export default function AuthLayout() {
  const { isReady, token } = useAuth();
  const colors = useColors();

  // Still checking the device for a saved login → show a spinner.
  if (!isReady) {
    return (
      <View className="flex-1 items-center justify-center bg-sand">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (token) return <Redirect href="/(tabs)" />;

  return <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />;
}
