import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColors } from '@/hooks/useColors';

type PrimaryButtonProps = {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ComponentProps<typeof Feather>['name'];
  testID?: string;
};

/** The app's main button (optional icon, shows a spinner while loading, greyed out when disabled). */
export function PrimaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  icon,
  testID,
}: PrimaryButtonProps) {
  const colors = useColors();
  const unavailable = disabled || loading;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: unavailable, busy: loading }}
      disabled={unavailable}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: unavailable ? colors.mutedForeground : colors.primary,
          borderRadius: colors.radius + 8,
          opacity: pressed && !unavailable ? 0.88 : 1,
        },
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator size="small" color={colors.primaryForeground} />
        ) : icon ? (
          <Feather name={icon} size={17} color={colors.primaryForeground} />
        ) : null}
        <Text style={[styles.title, { color: colors.primaryForeground }]}>{title}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 54, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
});
