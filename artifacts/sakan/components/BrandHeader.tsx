import { Image, StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';

/** The Sakan logo + name (+ optional subtitle), shown at the top of the login/register screens. */
export function BrandHeader({ subtitle }: { subtitle?: string }) {
  const colors = useColors();
  return (
    <View style={styles.row}>
      <Image
        source={require('../assets/images/icon_2.png')}
        accessibilityLabel="Sakan"
        style={styles.logo}
      />
      <View style={styles.copy}>
        <Text style={[styles.name, { color: colors.foreground }]}>sakan</Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  logo: { width: 50, height: 50, borderRadius: 15 },
  copy: { flex: 1 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.6 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2 },
});
