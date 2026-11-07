import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { hasSeenWelcome } from '@/utils/onboarding';

/**
 * The first screen the app opens: a "traffic cop".
 *   Logged in                     → Home.
 *   First visit on this device    → the welcome screen (what Sakan is; explore, log in or sign up).
 *   Returning guest               → Home, browsing as a guest. Nobody is forced to log in to look around.
 */
export default function IndexScreen() {
  const { isReady, token } = useAuth();
  const colors = useColors();
  const [seenWelcome, setSeenWelcome] = useState<boolean | null>(null);

  useEffect(() => {
    void hasSeenWelcome().then(setSeenWelcome);
  }, []);

  if (!isReady || seenWelcome === null) {
    return (
      <View className="flex-1 items-center justify-center bg-sand">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return <Redirect href={token || seenWelcome ? '/(tabs)' : '/welcome'} />;
}
