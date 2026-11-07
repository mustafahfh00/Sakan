import { Feather } from '@expo/vector-icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getSearchListingsQueryKey,
  searchListings,
  type ListingSummary,
} from '@workspace/api-client-react';
import { LeafletMap, type MapMarker } from '@/components/LeafletMap';
import { ListingCard } from '@/components/ListingCard';
import { ListingFiltersSheet } from '@/components/ListingFiltersSheet';
import { useAuth } from '@/contexts/AuthContext';
import { useSearch } from '@/contexts/SearchContext';
import { useColors } from '@/hooks/useColors';
import { usePlaceNames } from '@/hooks/usePlaceNames';
import { getErrorMessage } from '@/utils/errors';
import { formatRent } from '@/utils/listings';
import { housingChips, housingParams, removeChip, type CriteriaChip, type HousingCriteria } from '@/utils/search';

/**
 * HOMES TAB (housing results).
 *   No search yet → a guided start ("Answer 4 quick questions") instead of a long list.
 *   After a search → the criteria as chips at the top (tap one to change just that answer, ✕ to drop
 *   it), how many homes match, and the results as a LIST or on a MAP. "Filters" opens every option at
 *   once for people who want them. The criteria live in SearchContext, not in the profile, so they
 *   stay when you open a listing and come back.
 * Results load 20 at a time; scrolling to the bottom loads the next page ("infinite scroll").
 */

const PAGE_SIZE = 20; // listings per page

export default function ListingsTab() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const search = useSearch();
  const places = usePlaceNames();
  const criteria = search.housing;
  const started = search.housingMode !== 'none';
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mapMode, setMapMode] = useState(false);

  // The search parameters sent to GET /api/listings. My university only adds the distance to each card.
  const params = useMemo(() => ({ ...housingParams(criteria, user?.universityId), limit: PAGE_SIZE }), [criteria, user?.universityId]);
  const chips = useMemo(() => housingChips(criteria, t, places), [criteria, t, places]);

  // Infinite query: loads page 1, then the next page (offset + 20) when the user scrolls down,
  // until all `total` results are loaded.
  const results = useInfiniteQuery({
    queryKey: [...getSearchListingsQueryKey(params), 'infinite'],
    queryFn: ({ pageParam }) => searchListings({ ...params, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.items.length < last.total ? last.offset + last.limit : undefined),
    enabled: started,
  });

  const items = useMemo(() => results.data?.pages.flatMap((page) => page.items) ?? [], [results.data]);
  const total = results.data?.pages[0]?.total ?? 0;
  const openListing = useCallback((id: string) => router.push(`/listings/${id}`), []);
  const update = (next: HousingCriteria) => search.setHousing(next, Object.keys(clean(next)).length ? 'guided' : 'browse');
  const editStep = (chip: CriteriaChip) => (chip.step ? router.push(`/find/home?step=${chip.step}&edit=1`) : setFiltersOpen(true));

  // Where distances are measured from, when it comes from the profile rather than this search.
  const distanceFromProfile = criteria.where !== 'university' && user?.universityId != null ? places.universityName(user.universityId) : undefined;
  const university = places.universities.find((u) => u.id === params.universityId);

  // Map pins: one per listing (or a shaded area if approximate) + one for the university.
  const markers = useMemo<MapMarker[]>(
    () => [
      ...items.map((item) => ({
        id: item.id, lat: item.location.lat, lng: item.location.lng, approximate: item.location.approximate,
        title: `${item.title} · ${formatRent(item.rentAmount, item.currency)}`,
      })),
      ...(university ? [{ id: 'university', lat: university.lat, lng: university.lng, title: university.shortName, kind: 'university' as const }] : []),
    ],
    [items, university],
  );
  const onMarkerPress = useCallback((id: string) => id !== 'university' && openListing(id), [openListing]);
  const renderItem = useCallback(({ item }: { item: ListingSummary }) => <ListingCard listing={item} onPress={openListing} />, [openListing]);

  const filtersSheet = (
    <ListingFiltersSheet
      visible={filtersOpen}
      criteria={criteria}
      gender={user?.gender}
      onClose={() => setFiltersOpen(false)}
      onApply={(next) => {
        update(next);
        setFiltersOpen(false);
      }}
    />
  );

  // ------------------------------------------------------------ no search yet: guided start
  if (!started) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={styles.startPage}>
          <Text style={[styles.title, { color: colors.foreground }]}>{t('homes.title')}</Text>
          <View style={[styles.startCard, { backgroundColor: colors.primary }]}>
            <Feather name="compass" size={28} color={colors.accent} />
            <Text style={[styles.startTitle, { color: colors.primaryForeground }]}>{t('homes.startTitle')}</Text>
            <Text style={[styles.startBody, { color: colors.primaryForeground }]}>{t('homes.startBody')}</Text>
            <Pressable testID="homes-start" accessibilityRole="button" onPress={() => router.push('/find/home')}
              style={[styles.startButton, { backgroundColor: colors.accent }]}>
              <Text style={[styles.startButtonText, { color: colors.accentForeground }]}>{t('homes.start')}</Text>
              <Feather name="arrow-right" size={17} color={colors.accentForeground} />
            </Pressable>
          </View>
          <AltRow testID="homes-assistant" icon="zap" title={t('homes.describe')} body={t('homes.describeBody')}
            onPress={() => router.navigate('/(tabs)/assistant')} />
          <AltRow testID="homes-browse-all" icon="list" title={t('homes.browseAll')} body={t('homes.browseAllBody')}
            onPress={() => search.setHousing({}, 'browse')} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ------------------------------------------------------------ results
  const header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.foreground }]}>{t('homes.title')}</Text>
        <Pressable testID="homes-new-search" accessibilityRole="button" onPress={() => router.push('/find/home')}
          style={[styles.newSearch, { borderColor: colors.primary }]}>
          <Feather name="refresh-cw" size={13} color={colors.primary} />
          <Text style={[styles.newSearchText, { color: colors.primary }]}>{t('homes.newSearch')}</Text>
        </Pressable>
      </View>

      <Text style={[styles.label, { color: colors.mutedForeground }]}>
        {chips.length ? t('homes.yourSearch') : t('homes.allHomes')}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
        {chips.map((chip) => (
          <View key={chip.key} style={[styles.chip, { backgroundColor: colors.secondary, borderColor: colors.primary + '33' }]}>
            <Pressable testID={`chip-${chip.key}`} accessibilityRole="button" accessibilityHint={t('homes.chipEditHint')}
              onPress={() => editStep(chip)} style={styles.chipLabel}>
              <Text style={[styles.chipText, { color: colors.primary }]}>{chip.label}</Text>
            </Pressable>
            <Pressable testID={`chip-remove-${chip.key}`} accessibilityRole="button" accessibilityLabel={t('homes.remove', { label: chip.label })}
              onPress={() => update(removeChip(criteria, chip))} hitSlop={8} style={styles.chipX}>
              <Feather name="x" size={13} color={colors.primary} />
            </Pressable>
          </View>
        ))}
        <Pressable testID="open-filters" accessibilityRole="button" onPress={() => setFiltersOpen(true)}
          style={[styles.chip, styles.filtersChip, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="sliders" size={13} color={colors.foreground} />
          <Text style={[styles.chipText, { color: colors.foreground }]}>{t('listings.filters')}</Text>
        </Pressable>
        {chips.length ? (
          <Pressable testID="homes-clear" accessibilityRole="button" onPress={() => search.setHousing({}, 'browse')} style={styles.clear}>
            <Text style={[styles.clearText, { color: colors.mutedForeground }]}>{t('homes.clearAll')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={styles.countRow}>
        <View style={styles.flex}>
          <Text testID="homes-count" style={[styles.count, { color: colors.foreground }]}>
            {results.data ? t('homes.count', { count: total }) : ' '}
          </Text>
          {distanceFromProfile ? (
            <Text style={[styles.profileNote, { color: colors.mutedForeground }]}>
              {t('homes.distanceFromProfile', { name: distanceFromProfile })}
            </Text>
          ) : null}
        </View>
        <Pressable testID="toggle-map" accessibilityRole="button" onPress={() => setMapMode((on) => !on)}
          style={[styles.viewToggle, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <Feather name={mapMode ? 'list' : 'map'} size={14} color={colors.primary} />
          <Text style={[styles.viewToggleText, { color: colors.primary }]}>{mapMode ? t('listings.listView') : t('listings.mapView')}</Text>
        </Pressable>
      </View>
    </View>
  );

  if (mapMode) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <View style={[styles.list, styles.mapPage, { paddingBottom: Math.max(insets.bottom, 18) + 70 }]}>
          {header}
          <View style={styles.flex}>
            <LeafletMap markers={markers} height={420} onMarkerPress={onMarkerPress} />
          </View>
          <Text style={[styles.profileNote, { color: colors.mutedForeground }]}>{t('listings.mapHint')}</Text>
        </View>
        {filtersSheet}
      </SafeAreaView>
    );
  }

  const empty = results.isLoading ? (
    <ActivityIndicator style={styles.loading} color={colors.primary} />
  ) : results.isError ? (
    <View style={styles.emptyState}>
      <Feather name="wifi-off" size={26} color={colors.mutedForeground} />
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('listings.loadError')}</Text>
      <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{getErrorMessage(results.error, '')}</Text>
      <Pressable testID="listings-retry" accessibilityRole="button" onPress={() => void results.refetch()}>
        <Text style={[styles.link, { color: colors.primary }]}>{t('common.retry')}</Text>
      </Pressable>
    </View>
  ) : (
    <View style={styles.emptyState}>
      <Feather name="search" size={26} color={colors.mutedForeground} />
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('homes.emptyTitle')}</Text>
      <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{chips.length ? t('homes.emptyHint') : t('listings.emptyHint')}</Text>
      {chips.slice(0, 3).map((chip) => (
        <Pressable key={chip.key} testID={`empty-remove-${chip.key}`} accessibilityRole="button" onPress={() => update(removeChip(criteria, chip))}
          style={[styles.relax, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <Feather name="minus-circle" size={14} color={colors.primary} />
          <Text style={[styles.relaxText, { color: colors.primary }]}>{t('homes.withoutChip', { label: chip.label })}</Text>
        </Pressable>
      ))}
      {chips.length ? (
        <Pressable testID="listings-clear" accessibilityRole="button" onPress={() => search.setHousing({}, 'browse')}>
          <Text style={[styles.link, { color: colors.primary }]}>{t('homes.browseAll')}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={results.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.footerSpinner} /> : null}
        ItemSeparatorComponent={Separator}
        contentContainerStyle={[styles.list, { paddingBottom: Math.max(insets.bottom, 18) + 100 }]}
        onEndReached={() => {
          if (results.hasNextPage && !results.isFetchingNextPage) void results.fetchNextPage();
        }}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl refreshing={results.isRefetching && !results.isFetchingNextPage} onRefresh={() => void results.refetch()} tintColor={colors.primary} />
        }
        initialNumToRender={6}
        windowSize={7}
        removeClippedSubviews
      />
      {filtersSheet}
    </SafeAreaView>
  );
}

// Criteria that actually filter something (sort alone doesn't count).
function clean(c: HousingCriteria): HousingCriteria {
  return Object.fromEntries(
    Object.entries(c).filter(([key, value]) => key !== 'sort' && key !== 'where' && value != null && !(Array.isArray(value) && !value.length)),
  );
}

function AltRow({ icon, title, body, onPress, testID }: {
  icon: React.ComponentProps<typeof Feather>['name']; title: string; body: string; onPress: () => void; testID: string;
}) {
  const colors = useColors();
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.alt, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.9 : 1 }]}>
      <View style={[styles.altIcon, { backgroundColor: colors.secondary }]}>
        <Feather name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.flex}>
        <Text style={[styles.altTitle, { color: colors.cardForeground }]}>{title}</Text>
        <Text style={[styles.altBody, { color: colors.mutedForeground }]}>{body}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: 20, paddingTop: 14 },
  startPage: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 40, gap: 12 },
  startCard: { borderRadius: 24, padding: 20, gap: 10, marginTop: 10, marginBottom: 4 },
  startTitle: { fontFamily: 'Inter_700Bold', fontSize: 22, lineHeight: 28, letterSpacing: -0.4 },
  startBody: { fontFamily: 'Inter_400Regular', fontSize: 13.5, lineHeight: 20, opacity: 0.88 },
  startButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, marginTop: 6 },
  startButtonText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  alt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 13 },
  altIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  altTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  altBody: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2, lineHeight: 17 },
  header: { gap: 8, marginBottom: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: -0.7 },
  newSearch: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 7 },
  newSearchText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 4 },
  chips: { gap: 7, paddingRight: 8, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 17, minHeight: 34 },
  chipLabel: { paddingLeft: 12, paddingRight: 4, paddingVertical: 7 },
  chipX: { paddingLeft: 3, paddingRight: 10, paddingVertical: 7 },
  chipText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  filtersChip: { gap: 6, paddingHorizontal: 12 },
  clear: { paddingHorizontal: 6, paddingVertical: 7 },
  clearText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, textDecorationLine: 'underline' },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 },
  count: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  profileNote: { fontFamily: 'Inter_400Regular', fontSize: 11.5, marginTop: 2 },
  viewToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 6 },
  viewToggleText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  mapPage: { flex: 1, gap: 10 },
  separator: { height: 14 },
  loading: { marginTop: 40 },
  footerSpinner: { marginVertical: 18 },
  emptyState: { alignItems: 'center', gap: 9, paddingVertical: 34, paddingHorizontal: 12 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, textAlign: 'center' },
  emptyHint: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  relax: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 9 },
  relaxText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  link: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 6 },
});
