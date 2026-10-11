import { Feather } from '@expo/vector-icons';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { RoommateMatch } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

// "Lana Hassan" → "LH" (for the round avatar).
export function initials(name: string): string {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('');
}

// Colour of the score: 75%+ navy (great match), 50-74% gold (OK), below 50% grey.
export function scoreColor(score: number, colors: ReturnType<typeof useColors>): string {
  return score >= 75 ? colors.primary : score >= 50 ? colors.accent : colors.mutedForeground;
}

// ONE ROOMMATE CARD in the Roommates tab: name, university, budget, score %, top reasons.
function RoommateCardInner({ match, onPress }: { match: RoommateMatch; onPress: (userId: string) => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user, profile } = match;
  const tint = scoreColor(match.score, colors);

  return (
    <Pressable
      testID={`roommate-${user.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${user.fullName}, ${t('roommates.match', { score: match.score })}`}
      onPress={() => onPress(user.id)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 6, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      <View style={styles.top}>
        <View style={[styles.avatar, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.avatarText, { color: colors.primary }]}>{initials(user.fullName)}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={[styles.name, { color: colors.cardForeground }]}>{user.fullName}</Text>
          <Text style={[styles.muted, { color: colors.mutedForeground }]} numberOfLines={1}>
            {[user.universityName, t(`roommates.situation.${profile.situation}`)].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={[styles.score, { borderColor: tint }]}>
          <Text style={[styles.scoreText, { color: tint }]}>{match.score}%</Text>
        </View>
      </View>

      <Text style={[styles.meta, { color: colors.cardForeground }]}>
        {t('roommates.budget', { min: profile.budgetMin.toLocaleString('en-US'), max: profile.budgetMax.toLocaleString('en-US') })}
        {'  ·  '}
        {t('roommates.moveIn', { date: profile.moveInDate })}
      </Text>

      <View style={styles.chips}>
        {match.highlights.slice(0, 3).map((reason) => (
          <View key={reason} style={[styles.chip, { backgroundColor: colors.secondary }]}>
            <Feather name="check" size={11} color={colors.primary} />
            <Text style={[styles.chipText, { color: colors.secondaryForeground }]}>{t(`roommates.highlight.${reason}`)}</Text>
          </View>
        ))}
        {match.conflicts.slice(0, 1).map((reason) => (
          <View key={reason} style={[styles.chip, { backgroundColor: colors.destructive + '14' }]}>
            <Feather name="alert-circle" size={11} color={colors.destructive} />
            <Text style={[styles.chipText, { color: colors.destructive }]}>{t(`roommates.conflict.${reason}`)}</Text>
          </View>
        ))}
      </View>
    </Pressable>
  );
}

export const RoommateCard = memo(RoommateCardInner);

const styles = StyleSheet.create({
  card: { borderWidth: 1, padding: 14, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  avatar: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2 },
  score: { borderWidth: 2, borderRadius: 22, paddingHorizontal: 10, paddingVertical: 6 },
  scoreText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  meta: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5 },
  chipText: { fontFamily: 'Inter_500Medium', fontSize: 11 },
});
