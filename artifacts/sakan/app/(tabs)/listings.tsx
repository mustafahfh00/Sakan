import { Feather } from '@expo/vector-icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetUniversitiesQueryKey,
  getSearchListingsQueryKey,
  searchListings,
  useGetUniversities,
  type ListingSummary,
  type SearchListingsParams,
} from '@workspace/api-client-react';
import { LeafletMap, type MapMarker } from '@/components/LeafletMap';
import { ListingCard } from '@/components/ListingCard';
import { formatRent } from '@/utils/listings';
import {
  DEFAULT_FILTERS,
  ListingFiltersSheet,
  countActiveFilters,
  type ListingFilters,
} from '@/components/ListingFiltersSheet';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';

/**
 * LISTINGS TAB (search): a search box, a filters button, and the results as a LIST or on a MAP.
 * Results load 20 at a time; scrolling to the bottom loads the next page ("infinite scroll").
 */

const PAGE_SIZE = 20; // listings per page

// "Debounce": wait until the user stops typing for 400 ms before searching,
// instead of sending a request for every letter.
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export default function ListingsTab() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [text, setText] = useState('');
  const query = useDebounced(text.trim(), 400);
  const [filters, setFilters] = useState<ListingFilters>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = countActiveFilters(filters);

  // The search parameters sent to GET /api/listings (filters + typed text + my university).
  const params = useMemo<SearchListingsParams>(
    () => ({
      ...filters,
      q: query || undefined,
      // Students see how far each place is from their university.
      universityId: user?.universityId ?? undefined,
      limit: PAGE_SIZE,
    }),
    [filters, query, user?.universityId],
  );

  // Infinite query: loads page 1, then the next page (offset + 20) when the user scrolls down,
  // until all `total` results are loaded.
  const search = useInfiniteQuery({
    queryKey: [...getSearchListingsQueryKey(params), 'infinite'],
    queryFn: ({ pageParam }) => searchListings({ ...params, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.items.length < last.total ? last.offset + last.limit : undefined),
  });

  const items = useMemo(() => search.data?.pages.flatMap((page) => page.items) ?? [], [search.data]);
  const total = search.data?.pages[0]?.total ?? 0;
  const openListing = useCallback((id: string) => router.push(`/listings/${id}`), []);
  const [mapMode, setMapMode] = useState(false);
  const universities = useGetUniversities({ query: { queryKey: getGetUniversitiesQueryKey(), staleTime: 60 * 60_000 } });
  const university = universities.data?.find((u) => u.id === user?.universityId);
  // Map pins: one per listing (or a shaded area if approximate) + one for my university.
  const markers = useMemo<MapMarker[]>(
    () => [
      ...items.map((item) => ({
        id: item.id, lat: item.location.lat, lng: item.location.lng, approximate: item.location.approximate,
        title: `${item.title} · ${formatRent(item.rentAmount, item.currency)}`,
      })),
      ...(university ? [{ id: 'university', lat: university.lat, lng: university.lng, title: t('listings.yourUniversity'), kind: 'university' as const }] : []),
    ],
    [items, university, t],
  );
  // Tapping a listing pin opens that listing.
  const onMarkerPress = useCallback((id: string) => id !== 'university' && openListing(id), [openListing]);

  const renderItem = useCallback(
    ({ item }: { item: ListingSummary }) => <ListingCard listing={item} onPress={openListing} />,
    [openListing],
  );

  const header = (
    <View style={styles.header}>
      <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>SAKAN · SULAIMANI</Text>
      <Text style={[styles.title, { color: colors.foreground }]}>{t('listings.browseTitle')}</Text>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{t('listings.browseSubtitle')}</Text>

      <View style={styles.searchRow}>
        <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.input }]}>
          <Feather name="search" size={16} color={colors.mutedForeground} />
          <TextInput
            testID="listings-search"
            value={text}
            onChangeText={setText}
            placeholder={t('listings.searchPlaceholder')}
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="search"
            autoCorrect={false}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {text ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('common.cancel')} onPress={() => setText('')} hitSlop={8}>
              <Feather name="x-circle" size={16} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          testID="open-filters"
          accessibilityRole="button"
          accessibilityLabel={t('listings.filters')}
          onPress={() => setFiltersOpen(true)}
          style={[
            styles.filterButton,
            { backgroundColor: activeFilters ? colors.primary : colors.card, borderColor: activeFilters ? colors.primary : colors.input },
          ]}
        >
          <Feather name="sliders" size={17} color={activeFilters ? colors.primaryForeground : colors.foreground} />
          {activeFilters ? (
            <View style={[styles.badge, { backgroundColor: colors.accent }]}>
              <Text style={[styles.badgeText, { color: colors.accentForeground }]}>{activeFilters}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <View style={styles.countRow}>
        <Text style={[styles.count, { color: colors.mutedForeground }]}>
          {search.data ? t('listings.results', { count: total }) : ''}
        </Text>
        <Pressable
          testID="toggle-map"
          accessibilityRole="button"
          onPress={() => setMapMode((on) => !on)}
          style={[styles.viewToggle, { borderColor: colors.border, backgroundColor: colors.card }]}
        >
          <Feather name={mapMode ? 'list' : 'map'} size={14} color={colors.primary} />
          <Text style={[styles.viewToggleText, { color: colors.primary }]}>
            {mapMode ? t('listings.listView') : t('listings.mapView')}
          </Text>
        </Pressable>
      </View>
    </View>
  );

  if (mapMode) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <View style={[styles.list, styles.mapPage, { paddingBottom: Math.max(insets.bottom, 18) + 70 }]}>
          {header}
          <View style={{ flex: 1 }}>
            <LeafletMap markers={markers} height={420} onMarkerPress={onMarkerPress} />
          </View>
          <Text style={[styles.count, { color: colors.mutedForeground }]}>{t('listings.mapHint')}</Text>
        </View>
        <ListingFiltersSheet
          visible={filtersOpen}
          filters={filters}
          gender={user?.gender}
          hasUniversity={user?.universityId != null}
          onClose={() => setFiltersOpen(false)}
          onApply={(next) => {
            setFilters(next);
            setFiltersOpen(false);
          }}
        />
      </SafeAreaView>
    );
  }

  const empty = search.isLoading ? (
    <ActivityIndicator style={styles.loading} color={colors.primary} />
  ) : search.isError ? (
    <View style={styles.emptyState}>
      <Feather name="wifi-off" size={26} color={colors.mutedForeground} />
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('listings.loadError')}</Text>
      <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{getErrorMessage(search.error, '')}</Text>
      <Pressable testID="listings-retry" accessibilityRole="button" onPress={() => void search.refetch()}>
        <Text style={[styles.link, { color: colors.primary }]}>{t('common.retry')}</Text>
      </Pressable>
    </View>
  ) : (
    <View style={styles.emptyState}>
      <Feather name="search" size={26} color={colors.mutedForeground} />
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('listings.empty')}</Text>
      <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{t('listings.emptyHint')}</Text>
      {activeFilters || text ? (
        <Pressable
          testID="listings-clear"
          accessibilityRole="button"
          onPress={() => {
            setFilters(DEFAULT_FILTERS);
            setText('');
          }}
        >
          <Text style={[styles.link, { color: colors.primary }]}>{t('listings.clearFilters')}</Text>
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
        ListFooterComponent={search.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.footerSpinner} /> : null}
        ItemSeparatorComponent={Separator}
        contentContainerStyle={[styles.list, { paddingBottom: Math.max(insets.bottom, 18) + 140 }]}
        onEndReached={() => {
          if (search.hasNextPage && !search.isFetchingNextPage) void search.fetchNextPage();
        }}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={search.isRefetching && !search.isFetchingNextPage}
            onRefresh={() => void search.refetch()}
            tintColor={colors.primary}
          />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={6}
        windowSize={7}
        removeClippedSubviews
      />

      <Pressable
        testID="post-listing"
        accessibilityRole="button"
        accessibilityLabel={t('listings.post')}
        onPress={() => router.push('/listings/new')}
        style={[styles.fab, { backgroundColor: colors.primary, bottom: Math.max(insets.bottom, 18) + 72 }]}
      >
        <Feather name="plus" size={20} color={colors.primaryForeground} />
        <Text style={[styles.fabText, { color: colors.primaryForeground }]}>{t('listings.post')}</Text>
      </Pressable>

      <ListingFiltersSheet
        visible={filtersOpen}
        filters={filters}
        gender={user?.gender}
        hasUniversity={user?.universityId != null}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => {
          setFilters(next);
          setFiltersOpen(false);
        }}
      />
    </SafeAreaView>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 20, paddingTop: 14 },
  header: { gap: 6, marginBottom: 16 },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.2 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: -0.7 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  searchRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  searchBox: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13 },
  searchInput: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 14, paddingVertical: 10 },
  filterButton: { width: 48, height: 48, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -5, right: -5, minWidth: 19, height: 19, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  count: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 6 },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 6, marginTop: 6 },
  viewToggleText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  mapPage: { flex: 1, gap: 10 },
  separator: { height: 14 },
  loading: { marginTop: 40 },
  footerSpinner: { marginVertical: 18 },
  emptyState: { alignItems: 'center', gap: 8, paddingVertical: 40, paddingHorizontal: 20 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, textAlign: 'center' },
  emptyHint: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  link: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 6 },
  fab: { position: 'absolute', right: 20, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, height: 50, borderRadius: 25, elevation: 4, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  fabText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
});
