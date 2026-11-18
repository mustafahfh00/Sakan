import { Feather } from '@expo/vector-icons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetRecommendedListingsQueryKey,
  useGetRecommendedListings,
  type RecommendedListing,
} from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { ListingCard } from '@/components/ListingCard';
import { RecommendWizard } from '@/components/RecommendWizard';
import { useSearch } from '@/contexts/SearchContext';
import { useColors } from '@/hooks/useColors';
import { usePlaceNames } from '@/hooks/usePlaceNames';
import { getErrorMessage } from '@/utils/errors';
import { recommendChips, recommendParams, type RecommendChip } from '@/utils/search';

/**
 * "HOMES PICKED FOR YOU" (opened from the card at the top of Home).
 *   Not answered yet → four questions (components/RecommendWizard.tsx).
 *   Answered         → the best homes for those answers, each with the reasons it was picked
 *                      ("In your budget", "Your area", "Near your university"...). Tap an answer chip to
 *                      change just that answer, or "Change answers" to go through them again.
 * The answers are kept on this device only (SearchContext), never in the profile. Needs an account.
 */
export default function RecommendScreen() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="star" title={t('recommend.screenTitle')} reason={t('gate.reason.recommend')}>
      <Recommendations />
    </RequireAuth>
  );
}

function Recommendations() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const search = useSearch();
  const places = usePlaceNames();
  const answers = search.recommend;
  // ?change=1 (Home card's "Change answers") opens the questions straight away.
  const { change } = useLocalSearchParams<{ change?: string }>();
  // The questions are open: everything again (step 1) or one answer (that step, editing).
  const [wizard, setWizard] = useState<{ step: number; editing: boolean } | null>(() =>
    change === '1' && answers ? { step: 1, editing: false } : null,
  );

  const params = useMemo(() => recommendParams(answers ?? {}, 20), [answers]);
  const picks = useGetRecommendedListings(params, {
    query: { queryKey: getGetRecommendedListingsQueryKey(params), enabled: answers != null && !wizard },
  });
  const chips = useMemo(() => (answers ? recommendChips(answers, t, places) : []), [answers, t, places]);
  const openListing = useCallback((id: string) => router.push(`/listings/${id}`), []);

  if (!answers || wizard) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title: t('recommend.screenTitle') }} />
        <RecommendWizard
          key={wizard ? `${wizard.step}-${wizard.editing}` : 'first'}
          startStep={wizard?.step ?? 1}
          editing={wizard?.editing ?? false}
          initial={answers ?? undefined}
          onFinish={(next) => {
            search.setRecommend(next);
            setWizard(null);
          }}
          // Leaving only makes sense when there are recommendations to go back to.
          onCancel={answers ? () => setWizard(null) : undefined}
        />
      </View>
    );
  }

  const header = (
    <View style={styles.header}>
      <Text style={[styles.title, { color: colors.foreground }]}>{t('recommend.resultsTitle')}</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>{t('recommend.resultsBody')}</Text>
      <Text style={[styles.label, { color: colors.mutedForeground }]}>{t('recommend.yourAnswers')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {chips.length ? (
          chips.map((chip: RecommendChip) => (
            <Pressable key={chip.key} testID={`rec-chip-${chip.key}`} accessibilityRole="button" accessibilityHint={t('homes.chipEditHint')}
              onPress={() => setWizard({ step: chip.step, editing: true })}
              style={[styles.chip, { backgroundColor: colors.secondary, borderColor: colors.primary + '33' }]}>
              <Text style={[styles.chipText, { color: colors.primary }]}>{chip.label}</Text>
              <Feather name="edit-2" size={11} color={colors.primary} />
            </Pressable>
          ))
        ) : (
          <Text style={[styles.body, { color: colors.mutedForeground }]}>{t('recommend.noPreferences')}</Text>
        )}
      </ScrollView>
      <Pressable testID="rec-change" accessibilityRole="button" onPress={() => setWizard({ step: 1, editing: false })}
        style={[styles.change, { borderColor: colors.primary }]}>
        <Feather name="refresh-cw" size={13} color={colors.primary} />
        <Text style={[styles.changeText, { color: colors.primary }]}>{t('recommend.change')}</Text>
      </Pressable>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: t('recommend.screenTitle') }} />
      <FlatList
        testID="rec-results"
        data={picks.data ?? []}
        keyExtractor={(item) => item.listing.id}
        ListHeaderComponent={header}
        renderItem={({ item, index }: { item: RecommendedListing; index: number }) => (
          <View style={styles.item}>
            <Text style={[styles.rank, { color: colors.mutedForeground }]}>{t('recommend.rank', { rank: index + 1 })}</Text>
            <ListingCard listing={item.listing} onPress={openListing} />
            <View style={styles.reasons}>
              {item.reasons.map((reason) => (
                <View key={reason} style={[styles.reason, { backgroundColor: colors.secondary }]}>
                  <Feather name="check" size={11} color={colors.primary} />
                  <Text style={[styles.reasonText, { color: colors.secondaryForeground }]}>{t(`recommended.reason.${reason}`)}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
        ItemSeparatorComponent={() => <View style={{ height: 18 }} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 30 }]}
        ListEmptyComponent={
          picks.isLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />
          ) : (
            <View testID="rec-empty" style={styles.empty}>
              <Feather name={picks.isError ? 'wifi-off' : 'search'} size={26} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {picks.isError ? getErrorMessage(picks.error, t('common.somethingWentWrong')) : t('recommend.emptyTitle')}
              </Text>
              <Text style={[styles.body, { color: colors.mutedForeground, textAlign: 'center' }]}>{t('recommend.emptyHint')}</Text>
              <Pressable testID="rec-browse" accessibilityRole="button" onPress={() => router.dismissTo('/(tabs)')}>
                <Text style={[styles.link, { color: colors.primary }]}>{t('homes.browseAll')}</Text>
              </Pressable>
            </View>
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: 20, paddingTop: 12 },
  header: { gap: 8, marginBottom: 18 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.4 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 6 },
  chips: { gap: 7, paddingRight: 8, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 17, paddingHorizontal: 12, minHeight: 34 },
  chipText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, marginTop: 4 },
  changeText: { fontFamily: 'Inter_600SemiBold', fontSize: 12.5 },
  item: { gap: 8 },
  rank: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5 },
  reasonText: { fontFamily: 'Inter_500Medium', fontSize: 11.5 },
  empty: { alignItems: 'center', gap: 9, paddingVertical: 30, paddingHorizontal: 12 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, textAlign: 'center' },
  link: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 6 },
});
