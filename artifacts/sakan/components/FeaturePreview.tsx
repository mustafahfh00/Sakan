import { Feather } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';

type FeaturePreviewProps = {
  icon: React.ComponentProps<typeof Feather>['name'];
  phase: string;
  title: string;
  description: string;
  detail: string;
};

export function FeaturePreview({
  icon,
  phase,
  title,
  description,
  detail,
}: FeaturePreviewProps) {
  const colors = useColors();

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <View style={styles.screen}>
        <View style={styles.topLine}>
          <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>
            SAKAN · SULAIMANI
          </Text>
          <View style={[styles.phaseBadge, { backgroundColor: colors.accent }]}>
            <Text style={[styles.phase, { color: colors.accentForeground }]}>{phase}</Text>
          </View>
        </View>

        <View
          style={[
            styles.iconBlock,
            { backgroundColor: colors.primary, borderRadius: colors.radius + 14 },
          ]}
        >
          <View style={[styles.iconOrb, { backgroundColor: colors.accent }]} />
          <Feather name={icon} size={36} color={colors.primaryForeground} />
        </View>

        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {description}
        </Text>

        <View style={[styles.note, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 5 }]}>
          <Feather name="info" size={17} color={colors.primary} />
          <Text style={[styles.noteText, { color: colors.cardForeground }]}>{detail}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 23, paddingTop: 18, paddingBottom: 28 },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.2 },
  phaseBadge: { borderRadius: 20, paddingHorizontal: 11, paddingVertical: 7 },
  phase: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.7 },
  iconBlock: {
    height: 192,
    marginTop: 46,
    marginBottom: 30,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iconOrb: {
    width: 155,
    height: 155,
    position: 'absolute',
    right: -45,
    top: -55,
    borderRadius: 100,
    opacity: 0.88,
  },
  title: { fontFamily: 'Inter_700Bold', fontSize: 29, letterSpacing: -0.7, lineHeight: 36 },
  description: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 23, marginTop: 12 },
  note: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 28,
    paddingHorizontal: 16,
    paddingVertical: 17,
  },
  noteText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 20 },
});
