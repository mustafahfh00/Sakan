import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  getGetMyRoommateProfileQueryKey,
  getGetRecommendedListingsQueryKey,
  useGetMyRoommateProfile,
  useGetRecommendedListings,
} from '@workspace/api-client-react';
import { ListingCard } from '@/components/ListingCard';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

/** "Recommended for you" on Home: budget, preferred areas and distance to the student's university. */
/**
 * "RECOMMENDED FOR YOU" on the Home screen: GET /api/listings/recommended, shown as cards with
 * the reasons as tags (fits your budget, preferred area, near your university, recently confirmed).
 * The ranking is done by the server (api-server/app/listings.py → recommended()).
 */
export function RecommendedListings() {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const recommended = useGetRecommendedListings({ query: { queryKey: getGetRecommendedListingsQueryKey() } });
  const profile = useGetMyRoommateProfile({
    query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false, enabled: user?.role === 'student' },
  });
  const needsPreferences = user?.role === 'student' && (profile.error as { status?: number } | null)?.status === 404;

  if (recommended.isLoading) return <ActivityIndicator color={colors.primary} />;
  if (!recommended.data?.length && !needsPreferences) return null;

  return (
    <View style={styles.wrap}>
      <View>
        <Text style={[styles.title, { color: colors.foreground }]}>{t('recommended.title')}</Text>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('recommended.hint')}</Text>
      </View>
      {needsPreferences ? (
        <Pressable
          testID="recommended-setup"
          accessibilityRole="button"
          onPress={() => router.push('/roommates/profile')}
          style={[styles.setup, { borderColor: colors.accent, backgroundColor: colors.accent + '1A' }]}
        >
          <Text style={[styles.setupText, { color: colors.accentForeground }]}>{t('recommended.setup')}</Text>
        </Pressable>
      ) : null}
      <FlatList
        horizontal
        data={recommended.data ?? []}
        keyExtractor={(item) => item.listing.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12 }}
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 4 },
  setup: { borderWidth: 1, borderRadius: 14, padding: 12 },
  setupText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  item: { width: 270, gap: 7 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  reason: { borderRadius: 10, paddingHorizontal: 7, paddingVertical: 4 },
  reasonText: { fontFamily: 'Inter_500Medium', fontSize: 10 },
});
