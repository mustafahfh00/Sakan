import { RequireAuth } from '@/components/AuthGate';
import { Feather } from '@expo/vector-icons';
import { Stack, router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getGetMyListingsQueryKey, useGetMyListings, type ListingSummary } from '@workspace/api-client-react';
import { ListingCard } from '@/components/ListingCard';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';

/** MY LISTINGS SCREEN: the listings I posted (GET /api/me/listings) + a button to post a new one. */
function MyListingsScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const listings = useGetMyListings({ query: { queryKey: getGetMyListingsQueryKey() } });
  const open = useCallback((id: string) => router.push(`/listings/${id}`), []);
  const renderItem = useCallback(
    ({ item }: { item: ListingSummary }) => <ListingCard listing={item} onPress={open} showStatus />,
    [open],
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t('profile.myListings'),
          headerRight: () => (
            <Pressable testID="my-listings-new" accessibilityRole="button" accessibilityLabel={t('listings.post')} onPress={() => router.push('/listings/new')} hitSlop={10}>
              <Feather name="plus" size={22} color={colors.primary} />
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={listings.data ?? []}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        refreshControl={
          <RefreshControl refreshing={listings.isRefetching} onRefresh={() => void listings.refetch()} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          listings.isLoading ? (
            <ActivityIndicator style={styles.loading} color={colors.primary} />
          ) : (
            <View style={styles.empty}>
              <Feather name={listings.isError ? 'wifi-off' : 'home'} size={28} color={colors.mutedForeground} />
              <Text style={[styles.emptyText, { color: colors.foreground }]}>
                {listings.isError ? getErrorMessage(listings.error, t('listings.loadError')) : t('profile.myListingsHint')}
              </Text>
              <PrimaryButton testID="my-listings-post" title={t('listings.post')} icon="plus" onPress={() => router.push('/listings/new')} />
            </View>
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { padding: 20 },
  separator: { height: 14 },
  loading: { marginTop: 40 },
  empty: { alignItems: 'stretch', gap: 14, paddingTop: 40 },
  emptyText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, textAlign: 'center' },
});

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function MyListingsScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="home" title={t('profile.myListings')} reason={t('gate.reason.postListing')}>
      <MyListingsScreen />
    </RequireAuth>
  );
}
