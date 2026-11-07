import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SearchListingsSort } from '@workspace/api-client-react';
import { ChipMultiSelect, ChipSelect } from '@/components/ChipSelect';
import { PrimaryButton } from '@/components/PrimaryButton';
import { AnyChips } from '@/components/Wizard';
import { useColors } from '@/hooks/useColors';
import { usePlaceNames } from '@/hooks/usePlaceNames';
import { AMENITIES, FURNISHED_OPTIONS, LISTING_TYPES } from '@/utils/listings';
import type { HousingCriteria } from '@/utils/search';

// ALL FILTERS AT ONCE ("Filters" on the Homes tab) — for people who prefer to set everything
// themselves instead of answering the guided questions. It edits the same search criteria
// (SearchContext), so the guided answers and these filters always agree. "Apply" sends them back.

type Props = {
  visible: boolean;
  criteria: HousingCriteria;
  /** The signed-in user's gender, for "only places open to me" (undefined for guests). */
  gender: 'male' | 'female' | undefined;
  onApply: (criteria: HousingCriteria) => void;
  onClose: () => void;
};

// "350,000" → 350000; empty → no limit.
function parseAmount(text: string): number | undefined {
  const digits = text.replace(/[^0-9]/g, '');
  return digits ? Number(digits) : undefined;
}

export function ListingFiltersSheet({ visible, criteria, gender, onApply, onClose }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const places = usePlaceNames();
  const [draft, setDraft] = useState<HousingCriteria>(criteria);

  useEffect(() => {
    if (visible) setDraft(criteria);
  }, [visible, criteria]);

  const set = (changes: Partial<HousingCriteria>) => setDraft((current) => ({ ...current, ...changes }));
  const where = draft.where ?? 'any';
  const nearUniversity = where === 'university' && draft.universityId != null;
  const sortValues: SearchListingsSort[] = nearUniversity
    ? ['distance', 'newest', 'price_asc', 'price_desc', 'recently_confirmed']
    : ['newest', 'price_asc', 'price_desc', 'recently_confirmed'];
  const invalidPrice = draft.minRent != null && draft.maxRent != null && draft.minRent > draft.maxRent;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 12 }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Pressable testID="filters-close" accessibilityRole="button" accessibilityLabel={t('common.cancel')} onPress={onClose} hitSlop={10}>
            <Feather name="x" size={22} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>{t('listings.filters')}</Text>
          <Pressable testID="filters-reset" accessibilityRole="button" onPress={() => setDraft({})} hitSlop={10}>
            <Text style={[styles.reset, { color: colors.primary }]}>{t('listings.filter.reset')}</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Section title={t('listings.filter.keyword')}>
            <TextInput
              testID="filter-keyword"
              value={draft.q ?? ''}
              onChangeText={(q) => set({ q: q || undefined })}
              placeholder={t('listings.searchPlaceholder')}
              placeholderTextColor={colors.mutedForeground}
              autoCorrect={false}
              style={[styles.input, { borderColor: colors.input, backgroundColor: colors.card, color: colors.foreground }]}
            />
          </Section>

          <Section title={t('listings.sort.label')}>
            <ChipSelect testID="filter-sort" options={sortValues.map((value) => ({ value, label: t(`listings.sort.${value}`) }))}
              value={draft.sort ?? (nearUniversity ? 'distance' : 'newest')} onChange={(sort) => set({ sort: sort ?? undefined })} />
          </Section>

          <Section title={t('listings.filter.type')}>
            <AnyChips testID="filter-type" anyLabel={t('find.any')} value={draft.type} onChange={(type) => set({ type })}
              options={LISTING_TYPES.map((value) => ({ value, label: t(`listings.type.${value}`) }))} />
          </Section>

          <Section title={t('listings.filter.where')}>
            <ChipSelect
              testID="filter-where"
              options={[
                { value: 'any' as const, label: t('find.home.anywhere') },
                { value: 'neighborhood' as const, label: t('find.home.inArea') },
                { value: 'university' as const, label: t('find.home.nearUniversity') },
              ]}
              value={where}
              onChange={(value) => set({ where: value ?? 'any', neighborhoodId: undefined, universityId: undefined, maxDistanceKm: undefined })}
            />
            {where === 'neighborhood' ? (
              <ChipSelect testID="filter-neighborhood" value={draft.neighborhoodId} onChange={(id) => set({ neighborhoodId: id ?? undefined })}
                options={places.neighborhoods.map((n) => ({ value: n.id, label: n.nameEn }))} />
            ) : null}
            {where === 'university' ? (
              <>
                <ChipSelect testID="filter-university" value={draft.universityId} onChange={(id) => set({ universityId: id ?? undefined })}
                  options={places.universities.map((u) => ({ value: u.id, label: u.shortName }))} />
                <AnyChips testID="filter-distance" anyLabel={t('find.home.anyDistance')} value={draft.maxDistanceKm}
                  onChange={(maxDistanceKm) => set({ maxDistanceKm })}
                  options={[1, 2, 5, 10].map((km) => ({ value: km, label: t('listings.filter.withinKm', { km }) }))} />
              </>
            ) : null}
          </Section>

          <Section title={t('listings.filter.price')}>
            <ChipSelect
              testID="filter-currency"
              options={[{ value: 'IQD' as const, label: 'IQD' }, { value: 'USD' as const, label: 'USD' }]}
              value={draft.currency ?? 'IQD'}
              onChange={(currency) => set({ currency: currency ?? undefined })}
            />
            <View style={styles.priceRow}>
              {(['minRent', 'maxRent'] as const).map((key) => (
                <TextInput
                  key={key}
                  testID={`filter-${key}`}
                  value={draft[key] != null ? String(draft[key]) : ''}
                  onChangeText={(text) => set({ [key]: parseAmount(text) })}
                  placeholder={t(key === 'minRent' ? 'listings.filter.minPrice' : 'listings.filter.maxPrice')}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  style={[styles.input, styles.flex, { borderColor: colors.input, backgroundColor: colors.card, color: colors.foreground }]}
                />
              ))}
            </View>
            {invalidPrice ? <Text style={[styles.error, { color: colors.destructive }]}>{t('find.home.budgetOrder')}</Text> : null}
          </Section>

          <Section title={t('listings.filter.bedrooms')}>
            <AnyChips testID="filter-bedrooms" anyLabel={t('find.any')} value={draft.minBedrooms} onChange={(minBedrooms) => set({ minBedrooms })}
              options={[1, 2, 3].map((n) => ({ value: n, label: `${n}+` }))} />
          </Section>

          <Section title={t('find.home.people')}>
            <AnyChips testID="filter-people" anyLabel={t('find.any')} value={draft.minOccupants} onChange={(minOccupants) => set({ minOccupants })}
              options={[1, 2, 3, 4].map((n) => ({ value: n, label: n === 4 ? '4+' : String(n) }))} />
          </Section>

          <Section title={t('listings.filter.furnished')}>
            <AnyChips testID="filter-furnished" anyLabel={t('find.any')} value={draft.furnished} onChange={(furnished) => set({ furnished })}
              options={FURNISHED_OPTIONS.map((value) => ({ value, label: t(`listings.furnished.${value}`) }))} />
          </Section>

          <Section title={t('find.home.amenities')}>
            <ChipMultiSelect testID="filter-amenities" values={draft.amenities ?? []} onChange={(amenities) => set({ amenities })}
              options={AMENITIES.map((value) => ({ value, label: t(`listings.amenity.${value}`) }))} />
          </Section>

          {gender ? (
            <View style={[styles.switchRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <Text style={[styles.switchLabel, { color: colors.cardForeground }]}>{t('listings.filter.openToMe')}</Text>
              <Switch
                testID="filter-open-to-me"
                value={draft.forGender != null}
                onValueChange={(on) => set({ forGender: on ? gender : undefined })}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.primaryForeground}
              />
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            testID="filters-apply"
            title={t('listings.filter.apply')}
            icon="check"
            disabled={invalidPrice || (where === 'neighborhood' && draft.neighborhoodId == null) || (where === 'university' && draft.universityId == null)}
            onPress={() => {
              // A price range only makes sense with a currency; default to IQD.
              const hasPrice = draft.minRent != null || draft.maxRent != null;
              onApply({ ...draft, where: where === 'any' ? undefined : where, currency: hasPrice ? draft.currency ?? 'IQD' : undefined });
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
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  headerTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  reset: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  content: { padding: 20, gap: 22 },
  section: { gap: 10 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  priceRow: { flexDirection: 'row', gap: 10 },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, fontFamily: 'Inter_400Regular', fontSize: 14 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 13 },
  switchLabel: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  footer: { paddingHorizontal: 20, paddingTop: 8 },
});
