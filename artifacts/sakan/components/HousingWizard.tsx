import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import {
  getGetMyRoommateProfileQueryKey,
  getGetNeighborhoodsQueryKey,
  getGetUniversitiesQueryKey,
  useGetMyRoommateProfile,
  useGetNeighborhoods,
  useGetUniversities,
  type Currency,
} from '@workspace/api-client-react';
import { ChipMultiSelect, ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { AnyChips, OptionCard, WizardLayout, WizardSection } from '@/components/Wizard';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { AMENITIES, LISTING_TYPES, formatRent } from '@/utils/listings';
import { dateInDays, type HousingCriteria } from '@/utils/search';

/**
 * THE GUIDED APARTMENT SEARCH (shown inside the Find Apartment tab), one question per step:
 *   1 What type of place?   2 Where?   3 Budget?   4 How much space?   5 Anything else?
 * Every question can be skipped, and nothing here is saved to the profile.
 *
 *   startStep + editing → open one step to change a single answer from the results.
 *   onFinish(criteria)  → the answers (the tab stores them in SearchContext and shows results).
 *   onCancel            → leave without changing anything (only when there are results to go back to).
 */

export const HOUSING_STEPS = 5;
const TYPE_ICONS = { apartment: 'home', private_room: 'key', shared_room: 'users' } as const;

// Ready-made budget ranges (per month).
const BUDGETS: Record<Currency, { key: string; min?: number; max?: number }[]> = {
  IQD: [
    { key: 'b1', max: 250_000 },
    { key: 'b2', min: 250_000, max: 400_000 },
    { key: 'b3', min: 400_000, max: 600_000 },
    { key: 'b4', min: 600_000 },
  ],
  USD: [
    { key: 'b1', max: 200 },
    { key: 'b2', min: 200, max: 350 },
    { key: 'b3', min: 350, max: 500 },
    { key: 'b4', min: 500 },
  ],
};

const MOVE_IN = [
  { key: 'now', days: 0 },
  { key: 'month', days: 31 },
  { key: 'three', days: 92 },
] as const;

// "350,000" → 350000; empty → undefined.
function parseAmount(text: string): number | undefined {
  const digits = text.replace(/[^0-9]/g, '');
  return digits ? Number(digits) : undefined;
}

type Props = {
  startStep?: number;
  editing?: boolean;
  initial?: HousingCriteria;
  onFinish: (criteria: HousingCriteria) => void;
  onCancel?: () => void;
};

export function HousingWizard({ startStep = 1, editing = false, initial = {}, onFinish, onCancel }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  // A new search starts empty ("choose entirely new requirements"); editing starts from the current one.
  const [draft, setDraft] = useState<HousingCriteria>(initial);
  const [step, setStep] = useState(Math.min(HOUSING_STEPS, Math.max(1, startStep)));
  const [budgetChoice, setBudgetChoice] = useState<string | undefined>(() => initialBudgetChoice(initial));

  const neighborhoods = useGetNeighborhoods({ query: { queryKey: getGetNeighborhoodsQueryKey(), staleTime: 60 * 60_000 } });
  const universities = useGetUniversities({ query: { queryKey: getGetUniversitiesQueryKey(), staleTime: 60 * 60_000 } });
  // The roommate profile's budget is offered as a shortcut — clearly labelled, never applied silently.
  const roommateProfile = useGetMyRoommateProfile({
    query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false, enabled: user?.role === 'student' },
  });

  const set = (changes: Partial<HousingCriteria>) => setDraft((d) => ({ ...d, ...changes }));
  const currency: Currency = draft.currency ?? 'IQD';

  const finish = (criteria: HousingCriteria = draft) => onFinish(criteria);
  const next = () => (editing || step === HOUSING_STEPS ? finish() : setStep(step + 1));
  // Back goes to the previous question; on the first one it leaves (if there is somewhere to go back to).
  const canStepBack = step > 1 && !(editing && step === startStep);
  const back = canStepBack ? () => setStep(step - 1) : onCancel;
  const last = editing || step === HOUSING_STEPS;
  const frame = {
    step, onBack: back, onClose: onCancel, next,
    primaryLabel: editing ? t('find.update') : step === HOUSING_STEPS ? t('find.home.show') : t('find.continue'),
    primaryIcon: last ? ('search' as const) : ('arrow-right' as const),
  };
  // Skip = no preference for this question, then the next one (or the results after the last).
  const skip = (clear: Partial<HousingCriteria>) =>
    editing ? undefined : () => (step === HOUSING_STEPS ? finish({ ...draft, ...clear }) : (set(clear), setStep(step + 1)));

  // ------------------------------------------------------------ step 1: type
  if (step === 1) {
    return (
      <Frame {...frame} title={t('find.home.typeTitle')} hint={t('find.home.typeHint')} onSkip={skip({ type: undefined })}>
        {LISTING_TYPES.map((type) => (
          <OptionCard key={type} testID={`find-type-${type}`} icon={TYPE_ICONS[type]} title={t(`listings.type.${type}`)}
            description={t(`find.home.typeDescription.${type}`)} selected={draft.type === type} onPress={() => set({ type })} />
        ))}
        <OptionCard testID="find-type-any" icon="grid" title={t('find.home.anyType')} description={t('find.home.anyTypeHint')}
          selected={draft.type == null} onPress={() => set({ type: undefined })} />
        <Pressable testID="find-ask-assistant" accessibilityRole="link" onPress={() => router.push('/assistant')} style={styles.assistant}>
          <Text style={[styles.assistantText, { color: colors.mutedForeground }]}>
            {t('find.home.preferDescribe')} <Text style={{ color: colors.primary, fontFamily: 'Inter_600SemiBold' }}>{t('find.home.askAssistant')}</Text>
          </Text>
        </Pressable>
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 2: where
  if (step === 2) {
    const where = draft.where ?? 'any';
    const myUniversity = user?.universityId ?? undefined;
    const incomplete =
      (where === 'neighborhood' && draft.neighborhoodId == null) || (where === 'university' && draft.universityId == null);
    return (
      <Frame {...frame} title={t('find.home.whereTitle')} hint={t('find.home.whereHint')} primaryDisabled={incomplete}
        onSkip={skip({ where: undefined, neighborhoodId: undefined, universityId: undefined, maxDistanceKm: undefined })}>
        <OptionCard testID="find-where-any" icon="globe" title={t('find.home.anywhere')} description={t('find.home.anywhereHint')}
          selected={where === 'any'} onPress={() => set({ where: 'any', neighborhoodId: undefined, universityId: undefined, maxDistanceKm: undefined })} />
        <OptionCard testID="find-where-university" icon="book-open" title={t('find.home.nearUniversity')} description={t('find.home.nearUniversityHint')}
          selected={where === 'university'}
          onPress={() => set({ where: 'university', neighborhoodId: undefined, universityId: draft.universityId ?? myUniversity, maxDistanceKm: draft.maxDistanceKm ?? 5 })} />
        {where === 'university' ? (
          <View style={styles.nested}>
            <WizardSection title={t('find.home.whichUniversity')}>
              <ChipSelect
                testID="find-university"
                options={(universities.data ?? []).map((u) => ({
                  value: u.id,
                  label: u.id === myUniversity ? `${u.shortName} · ${t('find.yours')}` : u.shortName,
                }))}
                value={draft.universityId}
                onChange={(id) => id != null && set({ universityId: id })}
              />
            </WizardSection>
            <WizardSection title={t('find.home.howFar')}>
              <ChipSelect
                testID="find-distance"
                options={[1, 2, 5, 10].map((km) => ({ value: km, label: t('listings.filter.withinKm', { km }) }))}
                value={draft.maxDistanceKm}
                allowNone
                onChange={(km) => set({ maxDistanceKm: km ?? undefined })}
              />
            </WizardSection>
          </View>
        ) : null}
        <OptionCard testID="find-where-neighborhood" icon="map-pin" title={t('find.home.inArea')} description={t('find.home.inAreaHint')}
          selected={where === 'neighborhood'} onPress={() => set({ where: 'neighborhood', universityId: undefined, maxDistanceKm: undefined })} />
        {where === 'neighborhood' ? (
          <View style={styles.nested}>
            <ChipSelect
              testID="find-neighborhood"
              options={(neighborhoods.data ?? []).map((n) => ({ value: n.id, label: n.nameEn }))}
              value={draft.neighborhoodId}
              onChange={(id) => id != null && set({ neighborhoodId: id })}
            />
          </View>
        ) : null}
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 3: budget
  if (step === 3) {
    const profile = roommateProfile.data;
    const chooseRange = (key: string, min?: number, max?: number, nextCurrency: Currency = currency) => {
      setBudgetChoice(key);
      set({ minRent: min, maxRent: max, currency: min != null || max != null ? nextCurrency : undefined });
    };
    const invalidBudget = draft.minRent != null && draft.maxRent != null && draft.minRent > draft.maxRent;
    return (
      <Frame {...frame} title={t('find.home.budgetTitle')} hint={t('find.home.budgetHint')} primaryDisabled={invalidBudget}
        onSkip={editing ? undefined : () => { chooseRange('none'); setStep(4); }}>
        <ChipSelect
          testID="find-currency"
          options={[{ value: 'IQD' as const, label: 'IQD' }, { value: 'USD' as const, label: 'USD ($)' }]}
          value={currency}
          onChange={(value) => {
            if (!value || value === currency) return;
            // Amounts don't convert between currencies: start the budget again.
            setBudgetChoice(undefined);
            set({ currency: value, minRent: undefined, maxRent: undefined });
          }}
        />
        {profile && currency === 'IQD' ? (
          <OptionCard testID="find-budget-profile" icon="user" title={t('find.usualBudget')}
            description={`${formatRent(profile.budgetMin, 'IQD')} – ${formatRent(profile.budgetMax, 'IQD')}`}
            badge={t('find.fromProfile')} selected={budgetChoice === 'profile'}
            onPress={() => chooseRange('profile', profile.budgetMin, profile.budgetMax, 'IQD')} />
        ) : null}
        {BUDGETS[currency].map((range) => (
          <OptionCard key={range.key} testID={`find-budget-${range.key}`} icon="dollar-sign" title={rangeLabel(range.min, range.max, currency, t)}
            selected={budgetChoice === range.key} onPress={() => chooseRange(range.key, range.min, range.max)} />
        ))}
        <OptionCard testID="find-budget-custom" icon="edit-3" title={t('find.home.customBudget')} selected={budgetChoice === 'custom'}
          onPress={() => setBudgetChoice('custom')} />
        {budgetChoice === 'custom' ? (
          <View style={[styles.row, styles.nested]}>
            <View style={styles.flex}>
              <FormField testID="find-min-rent" label={t('listings.filter.minPrice')} keyboardType="number-pad"
                value={draft.minRent != null ? draft.minRent.toLocaleString('en-US') : ''}
                onChangeText={(text) => set({ minRent: parseAmount(text), currency })} />
            </View>
            <View style={styles.flex}>
              <FormField testID="find-max-rent" label={t('listings.filter.maxPrice')} keyboardType="number-pad"
                value={draft.maxRent != null ? draft.maxRent.toLocaleString('en-US') : ''}
                onChangeText={(text) => set({ maxRent: parseAmount(text), currency })} />
            </View>
          </View>
        ) : null}
        {budgetChoice === 'custom' && invalidBudget ? (
          <Text style={[styles.error, { color: colors.destructive }]}>{t('find.home.budgetOrder')}</Text>
        ) : null}
        <OptionCard testID="find-budget-none" icon="minus-circle" title={t('find.home.noBudget')} description={t('find.home.noBudgetHint')}
          selected={budgetChoice === 'none'} onPress={() => chooseRange('none')} />
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 4: how much space
  if (step === 4) {
    return (
      <Frame {...frame} title={t('find.home.sizeTitle')} hint={t('find.home.sizeHint')}
        onSkip={skip({ minBedrooms: undefined, minOccupants: undefined })}>
        <WizardSection title={t('listings.filter.bedrooms')}>
          <AnyChips testID="find-bedrooms" anyLabel={t('find.any')} value={draft.minBedrooms}
            options={[1, 2, 3].map((n) => ({ value: n, label: `${n}+` }))} onChange={(minBedrooms) => set({ minBedrooms })} />
        </WizardSection>
        <WizardSection title={t('find.home.people')} hint={t('find.home.peopleHint')}>
          <AnyChips testID="find-people" anyLabel={t('find.any')} value={draft.minOccupants}
            options={[1, 2, 3, 4].map((n) => ({ value: n, label: n === 4 ? '4+' : String(n) }))} onChange={(minOccupants) => set({ minOccupants })} />
        </WizardSection>
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 5: anything else (optional)
  return (
    <Frame {...frame} title={t('find.home.extrasTitle')} hint={t('find.home.extrasHint')}
      onSkip={skip({ furnished: undefined, availableBy: undefined, amenities: undefined, forGender: undefined })}>
      <WizardSection title={t('listings.filter.furnished')}>
        <AnyChips testID="find-furnished" anyLabel={t('find.any')} value={draft.furnished}
          options={(['yes', 'partial', 'no'] as const).map((value) => ({ value, label: t(`listings.furnished.${value}`) }))}
          onChange={(furnished) => set({ furnished })} />
      </WizardSection>
      <WizardSection title={t('find.home.moveIn')}>
        <AnyChips testID="find-move-in" anyLabel={t('find.home.anyTime')} value={moveInKey(draft.availableBy)}
          options={MOVE_IN.map((m) => ({ value: m.key, label: t(`find.home.moveInOption.${m.key}`) }))}
          onChange={(key) => set({ availableBy: key ? dateInDays(MOVE_IN.find((m) => m.key === key)!.days) : undefined })} />
      </WizardSection>
      <WizardSection title={t('find.home.amenities')} hint={t('find.home.amenitiesHint')}>
        <ChipMultiSelect testID="find-amenities" values={draft.amenities ?? []} onChange={(amenities) => set({ amenities })}
          options={AMENITIES.map((value) => ({ value, label: t(`listings.amenity.${value}`) }))} />
      </WizardSection>
      {user?.gender ? (
        <View style={[styles.switchRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.flex}>
            <Text style={[styles.switchLabel, { color: colors.cardForeground }]}>{t('listings.filter.openToMe')}</Text>
            <Text style={[styles.switchHint, { color: colors.mutedForeground }]}>{t('find.home.openToMeHint')}</Text>
          </View>
          <Switch testID="find-open-to-me" value={draft.forGender != null} onValueChange={(on) => set({ forGender: on ? user.gender : undefined })}
            trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.primaryForeground} />
        </View>
      ) : null}
    </Frame>
  );
}

// Every step shares the same frame (progress, back, skip, primary button).
// Declared outside the wizard so React keeps the same inputs (and keyboard focus) between renders.
function Frame(props: {
  step: number; title: string; hint?: string; onBack?: () => void; onClose?: () => void; next: () => void;
  primaryLabel: string; primaryIcon: 'search' | 'arrow-right'; primaryDisabled?: boolean; onSkip?: () => void; children: React.ReactNode;
}) {
  return (
    <WizardLayout embedded step={props.step} total={HOUSING_STEPS} title={props.title} hint={props.hint} onBack={props.onBack}
      onClose={props.onClose} primaryLabel={props.primaryLabel} primaryIcon={props.primaryIcon}
      primaryDisabled={props.primaryDisabled} onPrimary={props.next} onSkip={props.onSkip}>
      {props.children}
    </WizardLayout>
  );
}

function rangeLabel(min: number | undefined, max: number | undefined, currency: Currency, t: TFunction) {
  if (min != null && max != null) return `${formatRent(min, currency)} – ${formatRent(max, currency)}`;
  if (max != null) return t('find.chip.under', { amount: formatRent(max, currency) });
  return t('find.chip.from', { amount: formatRent(min!, currency) });
}

// Which ready-made budget the saved criteria correspond to (for editing).
function initialBudgetChoice(c: HousingCriteria): string | undefined {
  if (c.minRent == null && c.maxRent == null) return undefined;
  const preset = BUDGETS[c.currency ?? 'IQD'].find((r) => r.min === c.minRent && r.max === c.maxRent);
  return preset?.key ?? 'custom';
}

// Which "move in" chip a saved date corresponds to (closest option).
function moveInKey(date: string | undefined): (typeof MOVE_IN)[number]['key'] | undefined {
  if (!date) return undefined;
  const days = Math.round((Date.parse(date) - Date.now()) / 86_400_000);
  return days <= 1 ? 'now' : days <= 40 ? 'month' : 'three';
}

const styles = StyleSheet.create({
  nested: { paddingLeft: 8, gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 6 },
  switchLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  switchHint: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 3 },
  assistant: { paddingVertical: 10, alignItems: 'center' },
  assistantText: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center' },
});
