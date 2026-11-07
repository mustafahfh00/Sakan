import { Redirect, Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

/**
 * Wrapper around the login and register screens (the "(auth)" group).
 * If you were ALREADY logged in when you got here, it skips these screens and sends you to the tabs.
 * (When you log in HERE, the screen itself takes you back to what you were doing — see login.tsx.)
 */
export default function AuthLayout() {
  const { isReady, token } = useAuth();
  const colors = useColors();
  // Only the token we had on arrival counts; signing in on these screens must not trigger this redirect.
  const [arrivedSignedIn] = useState(() => isReady && Boolean(token));

  // Still checking the device for a saved login → show a spinner.
  if (!isReady) {
    return (
      <View className="flex-1 items-center justify-center bg-sand">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (arrivedSignedIn) return <Redirect href="/(tabs)" />;

  return <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />;
}
