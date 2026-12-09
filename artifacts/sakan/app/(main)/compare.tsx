import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useCompareListings, type ListingDetail } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { formatRent } from '@/utils/listings';

/**
 * COMPARE 2-3 homes. Each home is a column; on a phone the table scrolls sideways and the row labels stay
 * above each value so nothing is cut off.
 */
export default function CompareScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const { ids } = useLocalSearchParams<{ ids: string }>();
  const q = useCompareListings({ ids: ids ?? '' }, { query: { queryKey: ['/api/compare', ids], enabled: Boolean(ids) } });
  const rows: { label: string; value: (l: ListingDetail) => string }[] = [
    { label: t('plat.compare.rent'), value: (l) => formatRent(l.rentAmount, l.currency) },
    { label: t('plat.compare.monthly'), value: (l) => formatRent(l.rentAmount + (l.billsIncluded.length ? 0 : l.estimatedUtilities ?? 0), l.currency) },
    { label: t('plat.cost.deposit'), value: (l) => (l.deposit ? formatRent(l.deposit, l.currency) : '—') },
    { label: t('plat.compare.area'), value: (l) => l.neighborhood.nameEn },
    { label: t('plat.compare.distance'), value: (l) => (l.distanceKm != null ? `${l.distanceKm} km` : '—') },
    { label: t('plat.compare.type'), value: (l) => t(`listings.type.${l.type}`) },
    { label: t('plat.compare.rooms'), value: (l) => (l.bedrooms === 0 ? t('listings.studio') : String(l.bedrooms)) },
    { label: t('plat.compare.people'), value: (l) => String(l.maxOccupants) },
    { label: t('plat.compare.furnished'), value: (l) => t(`listings.furnished.${l.furnished}`) },
    { label: t('plat.compare.bills'), value: (l) => (l.billsIncluded.length ? l.billsIncluded.map((b) => t(`listings.bill.${b}`)).join(', ') : t('listings.detail.noBills')) },
    { label: t('plat.compare.minStay'), value: (l) => (l.minRentalMonths ? t('rental.apply.monthsOption', { count: l.minRentalMonths }) : '—') },
    { label: t('plat.compare.available'), value: (l) => l.availableFrom },
    { label: t('plat.compare.verified'), value: (l) => (l.ownerVerified ? t('verify.badge') : t('verify.notVerified')) },
  ];
  return (
    <>
      <Stack.Screen options={{ title: t('plat.compare.title') }} />
      {q.isLoading ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} /> : null}
      <ScrollView horizontal contentContainerStyle={{ padding: 16 }}>
        <ScrollView>
          <View style={styles.cols}>
            {q.data?.map((l) => (
              <View key={l.id} testID={`compare-${l.id}`} style={[styles.col, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Pressable onPress={() => router.push(`/listings/${l.id}`)}>
                  <Text style={[styles.title, { color: colors.primary }]} numberOfLines={3}>{l.title}</Text>
                </Pressable>
                {rows.map((r) => (
                  <View key={r.label}>
                    <Text style={[styles.label, { color: colors.mutedForeground }]}>{r.label}</Text>
                    <Text style={[styles.value, { color: colors.cardForeground }]}>{r.value(l)}</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: 'row', gap: 12 },
  col: { width: 190, borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 14, minHeight: 54 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 11, textTransform: 'uppercase' },
  value: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});
