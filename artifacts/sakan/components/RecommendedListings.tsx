import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { getGetRecommendedListingsQueryKey, useGetRecommendedListings } from '@workspace/api-client-react';
import { openAuth } from '@/components/AuthGate';
import { ListingCard } from '@/components/ListingCard';
import { useAuth } from '@/contexts/AuthContext';
import { useSearch } from '@/contexts/SearchContext';
import { useColors } from '@/hooks/useColors';
import { usePlaceNames } from '@/hooks/usePlaceNames';
import { recommendChips, recommendParams } from '@/utils/search';

/**
 * "HOMES PICKED FOR YOU" — the card at the top of the Home feed.
 *   Not answered yet → a clear invitation: "Answer 4 quick questions" → app/(main)/recommend.tsx.
 *     Guests are asked to create an account first and then go straight on to the questions.
 *   Answered         → the top picks for those answers (GET /api/listings/recommended?basedOn=answers),
 *                      each with the reasons as tags, plus "See all" and "Change answers".
 * It sits above the feed and never filters it.
 */
export function RecommendationsCard() {
  const { t } = useTranslation();
  const colors = useColors();
  const { token } = useAuth();
  const { recommend: answers } = useSearch();
  const places = usePlaceNames();
  const params = useMemo(() => recommendParams(answers ?? {}, 6), [answers]);
  const picks = useGetRecommendedListings(params, {
    query: { queryKey: getGetRecommendedListingsQueryKey(params), enabled: Boolean(token) && answers != null },
  });

  const start = () => {
    if (token) router.push('/recommend');
    else openAuth('register', { reason: t('gate.reason.recommend'), continueTo: '/recommend' });
  };

  // ------------------------------------------------------------ invitation
  if (!token || !answers) {
    return (
      <Pressable testID="rec-card" accessibilityRole="button" onPress={start}
        style={({ pressed }) => [styles.invite, { backgroundColor: colors.primary, opacity: pressed ? 0.93 : 1 }]}>
        <View style={styles.inviteTop}>
          <View style={[styles.inviteIcon, { backgroundColor: colors.accent }]}>
            <Feather name="star" size={20} color={colors.accentForeground} />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.inviteTitle, { color: colors.primaryForeground }]}>{t('recommend.cardTitle')}</Text>
            <Text style={[styles.inviteBody, { color: colors.primaryForeground }]}>{t('recommend.cardBody')}</Text>
          </View>
        </View>
        <View style={[styles.inviteButton, { backgroundColor: colors.accent }]}>
          <Text style={[styles.inviteButtonText, { color: colors.accentForeground }]}>{t('recommend.cardButton')}</Text>
          <Feather name="arrow-right" size={16} color={colors.accentForeground} />
        </View>
      </Pressable>
    );
  }

  // ------------------------------------------------------------ the picks
  const summary = recommendChips(answers, t, places).map((c) => c.label).join(' · ');
  return (
    <View testID="rec-picks" style={[styles.picks, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.picksHeader}>
        <View style={[styles.smallIcon, { backgroundColor: colors.accent + '30' }]}>
          <Feather name="star" size={15} color={colors.accentForeground} />
        </View>
        <View style={styles.flex}>
          <Text style={[styles.picksTitle, { color: colors.foreground }]}>{t('recommended.title')}</Text>
          <Text numberOfLines={1} style={[styles.summary, { color: colors.mutedForeground }]}>{summary || t('recommend.noPreferences')}</Text>
        </View>
      </View>
      {picks.isLoading ? (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      ) : picks.data?.length ? (
        <FlatList
          horizontal
          data={picks.data}
          keyExtractor={(item) => item.listing.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
          renderItem={({ item }) => (
            <View style={styles.item}>
              <ListingCard listing={item.listing} onPress={(id) => router.push(`/listings/${id}`)} />
              <View style={styles.reasons}>
                {item.reasons.map((reason) => (
                  <View key={reason} style={[styles.reason, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.reasonText, { color: colors.secondaryForeground }]}>{t(`recommended.reason.${reason}`)}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        />
      ) : (
        <Text style={[styles.summary, { color: colors.mutedForeground }]}>{t('recommend.emptyTitle')}</Text>
      )}
      <View style={styles.actions}>
        <Pressable testID="rec-see-all" accessibilityRole="button" onPress={() => router.push('/recommend')} style={[styles.action, { backgroundColor: colors.primary }]}>
          <Text style={[styles.actionText, { color: colors.primaryForeground }]}>{t('recommend.seeAll')}</Text>
        </Pressable>
        <Pressable testID="rec-card-change" accessibilityRole="button" onPress={() => router.push('/recommend?change=1')}
          style={[styles.action, styles.outline, { borderColor: colors.primary }]}>
          <Text style={[styles.actionText, { color: colors.primary }]}>{t('recommend.change')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  invite: { borderRadius: 22, padding: 16, gap: 14 },
  inviteTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  inviteIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  inviteTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.2 },
  inviteBody: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19, opacity: 0.9, marginTop: 3 },
  inviteButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 15, minHeight: 46 },
  inviteButtonText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  picks: { borderWidth: 1, borderRadius: 22, padding: 14, gap: 12 },
  picksHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  smallIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  picksTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  summary: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2 },
  loading: { marginVertical: 20 },
  row: { gap: 12 },
  item: { width: 250, gap: 7 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  reason: { borderRadius: 10, paddingHorizontal: 7, paddingVertical: 4 },
  reasonText: { fontFamily: 'Inter_500Medium', fontSize: 10.5 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, minHeight: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  outline: { borderWidth: 1.5 },
  actionText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});
