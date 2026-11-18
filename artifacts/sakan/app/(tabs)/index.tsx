import { Feather } from '@expo/vector-icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  getSearchListingsQueryKey,
  searchListings,
  type ListingSummary,
  type SearchListingsParams,
  type SearchListingsSort,
} from '@workspace/api-client-react';
import { AppHeader } from '@/components/AppHeader';
import { openAuth } from '@/components/AuthGate';
import { ChipSelect } from '@/components/ChipSelect';
import { ListingCard } from '@/components/ListingCard';
import { RecommendationsCard } from '@/components/RecommendedListings';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';
import { hasSeenWelcome, markWelcomeSeen } from '@/utils/onboarding';

/**
 * HOME TAB — a feed of every available home, straight away. No questions, no sign-in, and NOT
 * narrowed by anything saved in the profile (the student's university only adds the distance shown
 * on each card). Light controls only: a search box and a sort order. For a focused search there's
 * the Find Apartment tab.
 * At the top: "Homes picked for you" (components/RecommendedListings.tsx) — answer 4 questions and get
 * recommendations with the reasons. It is a separate, labelled card and never filters the feed.
 * Guests see a small, dismissible introduction to Sakan at the top.
 * Listings load 20 at a time as you scroll. GET /api/listings is public.
 */

const PAGE_SIZE = 20;

// Wait until the user stops typing (400 ms) before searching.
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export default function HomeFeed() {
  const { t } = useTranslation();
  const colors = useColors();
  const { user, token } = useAuth();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 400);
  const [sort, setSort] = useState<SearchListingsSort>('newest');
  const [introDismissed, setIntroDismissed] = useState(true);

  useEffect(() => {
    void hasSeenWelcome().then(setIntroDismissed);
  }, []);
  const dismissIntro = () => {
    markWelcomeSeen();
    setIntroDismissed(true);
  };

  const hasUniversity = user?.universityId != null;
  const params = useMemo<SearchListingsParams>(
    () => ({
      q: q || undefined,
      sort: sort === 'distance' && !hasUniversity ? 'newest' : sort,
      // Only to show "x km from your university" on the cards — never a filter.
      universityId: user?.universityId ?? undefined,
      limit: PAGE_SIZE,
    }),
    [q, sort, hasUniversity, user?.universityId],
  );

  const feed = useInfiniteQuery({
    queryKey: [...getSearchListingsQueryKey(params), 'home-feed'],
    queryFn: ({ pageParam }) => searchListings({ ...params, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.items.length < last.total ? last.offset + last.limit : undefined),
  });
  const items = useMemo(() => feed.data?.pages.flatMap((page) => page.items) ?? [], [feed.data]);
  const total = feed.data?.pages[0]?.total ?? 0;

  const openListing = useCallback((id: string) => router.push(`/listings/${id}`), []);
  const renderItem = useCallback(({ item }: { item: ListingSummary }) => <ListingCard listing={item} onPress={openListing} />, [openListing]);

  const sortValues: SearchListingsSort[] = hasUniversity
    ? ['newest', 'price_asc', 'distance', 'recently_confirmed']
    : ['newest', 'price_asc', 'recently_confirmed'];

  const header = (
    <View style={styles.headerBlock}>
      {!token && !introDismissed ? (
        <View testID="home-intro" style={[styles.intro, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Pressable testID="home-intro-dismiss" accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={dismissIntro}
            hitSlop={10} style={styles.introClose}>
            <Feather name="x" size={17} color={colors.mutedForeground} />
          </Pressable>
          <Text style={[styles.introTitle, { color: colors.foreground }]}>{t('feed.introTitle')}</Text>
          <Text style={[styles.introBody, { color: colors.mutedForeground }]}>{t('feed.introBody')}</Text>
          <View style={styles.introButtons}>
            <Pressable testID="home-intro-register" accessibilityRole="button" onPress={() => openAuth('register', { returnTo: '/' })}
              style={[styles.introButton, { backgroundColor: colors.primary }]}>
              <Text style={[styles.introButtonText, { color: colors.primaryForeground }]}>{t('menu.register')}</Text>
            </Pressable>
            <Pressable testID="home-intro-login" accessibilityRole="button" onPress={() => openAuth('login', { returnTo: '/' })}
              style={[styles.introButton, styles.introOutline, { borderColor: colors.primary }]}>
              <Text style={[styles.introButtonText, { color: colors.primary }]}>{t('menu.login')}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Homes picked for you: obvious, at the top; hidden while typing a search so results stay in focus. */}
      {!q ? <RecommendationsCard /> : null}

      <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.input }]}>
        <Feather name="search" size={16} color={colors.mutedForeground} />
        <TextInput
          testID="feed-search"
          value={text}
          onChangeText={setText}
          placeholder={t('feed.searchPlaceholder')}
          placeholderTextColor={colors.mutedForeground}
          returnKeyType="search"
          autoCorrect={false}
          style={[styles.searchInput, { color: colors.foreground }]}
        />
        {text ? (
          <Pressable testID="feed-search-clear" accessibilityRole="button" accessibilityLabel={t('feed.clearSearch')} onPress={() => setText('')} hitSlop={8}>
            <Feather name="x-circle" size={16} color={colors.mutedForeground} />
          </Pressable>
        ) : null}
      </View>
      <ChipSelect testID="feed-sort" options={sortValues.map((value) => ({ value, label: t(`feed.sort.${value}`) }))}
        value={params.sort} onChange={(value) => value && setSort(value)} />


      <View style={styles.feedTitleRow}>
        <Text style={[styles.feedTitle, { color: colors.foreground }]}>{q ? t('feed.resultsFor', { q }) : t('feed.title')}</Text>
        {feed.data ? <Text testID="feed-count" style={[styles.feedCount, { color: colors.mutedForeground }]}>{t('feed.count', { count: total })}</Text> : null}
      </View>
    </View>
  );

  const empty = feed.isLoading ? (
    <ActivityIndicator testID="feed-loading" style={styles.loading} color={colors.primary} />
  ) : feed.isError ? (
    <View testID="feed-error" style={styles.emptyState}>
      <Feather name="wifi-off" size={26} color={colors.mutedForeground} />
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('listings.loadError')}</Text>
      <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{getErrorMessage(feed.error, '')}</Text>
      <Pressable testID="feed-retry" accessibilityRole="button" onPress={() => void feed.refetch()}>
        <Text style={[styles.link, { color: colors.primary }]}>{t('common.retry')}</Text>
      </Pressable>
    </View>
  ) : (
    <View testID="feed-empty" style={styles.emptyState}>
      <Feather name="home" size={26} color={colors.mutedForeground} />
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{q ? t('feed.noMatch', { q }) : t('feed.empty')}</Text>
      <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{q ? t('feed.noMatchHint') : t('feed.emptyHint')}</Text>
      {q ? (
        <Pressable testID="feed-empty-clear" accessibilityRole="button" onPress={() => setText('')}>
          <Text style={[styles.link, { color: colors.primary }]}>{t('feed.clearSearch')}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <AppHeader />
      <FlatList
        testID="home-feed"
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={
          feed.isFetchingNextPage ? (
            <ActivityIndicator color={colors.primary} style={styles.footerSpinner} />
          ) : items.length && !feed.hasNextPage ? (
            <Text style={[styles.end, { color: colors.mutedForeground }]}>{t('feed.end')}</Text>
          ) : null
        }
        ItemSeparatorComponent={Separator}
        contentContainerStyle={styles.list}
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
        }}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl refreshing={feed.isRefetching && !feed.isFetchingNextPage} onRefresh={() => void feed.refetch()} tintColor={colors.primary} />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={6}
        windowSize={7}
        removeClippedSubviews
      />
    </SafeAreaView>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 30 },
  headerBlock: { gap: 12, marginBottom: 14 },
  intro: { borderRadius: 22, borderWidth: 1, padding: 16, gap: 7 },
  introClose: { position: 'absolute', right: 12, top: 12, zIndex: 1 },
  introTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, lineHeight: 23, letterSpacing: -0.3, paddingRight: 24 },
  introBody: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  introButtons: { flexDirection: 'row', gap: 8, marginTop: 6 },
  introButton: { flex: 1, minHeight: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  introOutline: { borderWidth: 1.5 },
  introButtonText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  searchBox: { minHeight: 48, borderWidth: 1, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13 },
  searchInput: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 14, paddingVertical: 10 },
  feedTitleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginTop: 6 },
  feedTitle: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 18, letterSpacing: -0.3 },
  feedCount: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  separator: { height: 14 },
  loading: { marginTop: 40 },
  footerSpinner: { marginVertical: 18 },
  end: { fontFamily: 'Inter_400Regular', fontSize: 12, textAlign: 'center', marginTop: 18 },
  emptyState: { alignItems: 'center', gap: 8, paddingVertical: 40, paddingHorizontal: 20 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, textAlign: 'center' },
  emptyHint: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  link: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 6 },
});
