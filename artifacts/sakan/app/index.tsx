import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

/**
 * The first screen the app opens: straight to the Home feed of available homes, for everyone.
 * No login wall and no intro screen in between — guests get a small, dismissible introduction at the
 * top of the feed instead.
 */
export default function IndexScreen() {
  const { isReady } = useAuth();
  const colors = useColors();

  if (!isReady) {
    return (
      <View className="flex-1 items-center justify-center bg-sand">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return <Redirect href="/(tabs)" />;
}
