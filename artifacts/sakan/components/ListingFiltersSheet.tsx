import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetNeighborhoodsQueryKey,
  useGetNeighborhoods,
  type SearchListingsParams,
  type SearchListingsSort,
} from '@workspace/api-client-react';
import { ChipSelect } from '@/components/ChipSelect';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { FURNISHED_OPTIONS, LISTING_TYPES } from '@/utils/listings';

export type ListingFilters = Pick<
  SearchListingsParams,
  'type' | 'minRent' | 'maxRent' | 'currency' | 'minBedrooms' | 'furnished' | 'forGender' | 'neighborhoodId' | 'maxDistanceKm' | 'sort'
>;

// THE FILTERS PANEL that slides up on the Listings tab: type, price range, bedrooms, furnished,
// neighborhood, "only places open to me", distance, sort order. "Apply" sends them back to the tab.

// No filters, newest first.
export const DEFAULT_FILTERS: ListingFilters = { sort: 'newest' };

/** How many filters differ from the defaults (sort doesn't count). */
export function countActiveFilters(filters: ListingFilters): number {
  return Object.entries(filters).filter(([key, value]) => key !== 'sort' && value != null).length;
}

type Props = {
  visible: boolean;
  filters: ListingFilters;
  /** The signed-in user's gender, for "only places open to me". */
  gender: 'male' | 'female' | undefined;
  hasUniversity: boolean;
  onApply: (filters: ListingFilters) => void;
  onClose: () => void;
};

// "350,000" → 350000; empty → no limit.
function parseAmount(text: string): number | undefined {
  const digits = text.replace(/[^0-9]/g, '');
  return digits ? Number(digits) : undefined;
}

export function ListingFiltersSheet({ visible, filters, gender, hasUniversity, onApply, onClose }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<ListingFilters>(filters);
  const neighborhoods = useGetNeighborhoods({
    query: { queryKey: getGetNeighborhoodsQueryKey(), staleTime: 60 * 60_000, enabled: visible },
  });

  useEffect(() => {
    if (visible) setDraft(filters);
  }, [visible, filters]);

  const set = <K extends keyof ListingFilters>(key: K, value: ListingFilters[K] | null) =>
    setDraft((current) => ({ ...current, [key]: value ?? undefined }));

  const sortValues: SearchListingsSort[] = hasUniversity
    ? ['newest', 'distance', 'price_asc', 'price_desc', 'recently_confirmed']
    : ['newest', 'price_asc', 'price_desc', 'recently_confirmed'];
  const sortOptions = sortValues.map((value) => ({ value, label: t(`listings.sort.${value}`) }));

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 12 }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Pressable testID="filters-close" accessibilityRole="button" accessibilityLabel={t('common.cancel')} onPress={onClose} hitSlop={10}>
            <Feather name="x" size={22} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>{t('listings.filters')}</Text>
          <Pressable testID="filters-reset" accessibilityRole="button" onPress={() => setDraft(DEFAULT_FILTERS)} hitSlop={10}>
            <Text style={[styles.reset, { color: colors.primary }]}>{t('listings.filter.reset')}</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Section title={t('listings.sort.label')}>
            <ChipSelect testID="filter-sort" options={sortOptions} value={draft.sort ?? 'newest'} onChange={(v) => set('sort', v)} />
          </Section>

          <Section title={t('listings.filter.type')}>
            <ChipSelect
              testID="filter-type"
              allowNone
              options={LISTING_TYPES.map((value) => ({ value, label: t(`listings.type.${value}`) }))}
              value={draft.type}
              onChange={(v) => set('type', v)}
            />
          </Section>

          <Section title={t('listings.filter.price')}>
            <ChipSelect
              testID="filter-currency"
              options={[
                { value: 'IQD' as const, label: 'IQD' },
                { value: 'USD' as const, label: 'USD' },
              ]}
              value={draft.currency ?? 'IQD'}
              onChange={(v) => set('currency', v)}
            />
            <View style={styles.priceRow}>
              {(['minRent', 'maxRent'] as const).map((key) => (
                <TextInput
                  key={key}
                  testID={`filter-${key}`}
                  value={draft[key] != null ? String(draft[key]) : ''}
                  onChangeText={(text) => set(key, parseAmount(text))}
                  placeholder={t(key === 'minRent' ? 'listings.filter.minPrice' : 'listings.filter.maxPrice')}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  style={[styles.input, { borderColor: colors.input, backgroundColor: colors.card, color: colors.foreground }]}
                />
              ))}
            </View>
          </Section>

          <Section title={t('listings.filter.bedrooms')}>
            <ChipSelect
              testID="filter-bedrooms"
              allowNone
              options={[1, 2, 3].map((n) => ({ value: n, label: `${n}+` }))}
              value={draft.minBedrooms}
              onChange={(v) => set('minBedrooms', v)}
            />
          </Section>

          <Section title={t('listings.filter.furnished')}>
            <ChipSelect
              testID="filter-furnished"
              allowNone
              options={FURNISHED_OPTIONS.map((value) => ({ value, label: t(`listings.furnished.${value}`) }))}
              value={draft.furnished}
              onChange={(v) => set('furnished', v)}
            />
          </Section>

          {gender ? (
            <View style={[styles.switchRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <Text style={[styles.switchLabel, { color: colors.cardForeground }]}>{t('listings.filter.openToMe')}</Text>
              <Switch
                testID="filter-open-to-me"
                value={draft.forGender != null}
                onValueChange={(on) => set('forGender', on ? gender : null)}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.primaryForeground}
              />
            </View>
          ) : null}

          {hasUniversity ? (
            <Section title={t('listings.filter.distance')}>
              <ChipSelect
                testID="filter-distance"
                allowNone
                options={[1, 2, 5, 10].map((km) => ({ value: km, label: t('listings.filter.withinKm', { km }) }))}
                value={draft.maxDistanceKm}
                onChange={(v) => set('maxDistanceKm', v)}
              />
            </Section>
          ) : null}

          <Section title={t('listings.filter.neighborhood')}>
            <ChipSelect
              testID="filter-neighborhood"
              allowNone
              options={(neighborhoods.data ?? []).map((n) => ({ value: n.id, label: n.nameEn }))}
              value={draft.neighborhoodId}
              onChange={(v) => set('neighborhoodId', v)}
            />
          </Section>
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            testID="filters-apply"
            title={t('listings.filter.apply')}
            icon="check"
            onPress={() => {
              // A price range only makes sense with a currency; default to IQD.
              const hasPrice = draft.minRent != null || draft.maxRent != null;
              onApply({ ...draft, currency: hasPrice ? draft.currency ?? 'IQD' : draft.currency });
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  headerTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  reset: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  content: { padding: 20, gap: 22 },
  section: { gap: 10 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  priceRow: { flexDirection: 'row', gap: 10 },
  input: { flex: 1, minHeight: 46, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, fontFamily: 'Inter_400Regular', fontSize: 14 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 13 },
  switchLabel: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  footer: { paddingHorizontal: 20, paddingTop: 8 },
});
