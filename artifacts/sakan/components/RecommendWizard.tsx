import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import {
  getGetMyRoommateProfileQueryKey,
  getGetNeighborhoodsQueryKey,
  getGetUniversitiesQueryKey,
  useGetMyRoommateProfile,
  useGetNeighborhoods,
  useGetUniversities,
} from '@workspace/api-client-react';
import { ChipMultiSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { AnyChips, OptionCard, WizardLayout, WizardSection } from '@/components/Wizard';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { LISTING_TYPES, formatRent } from '@/utils/listings';
import type { RecommendCriteria } from '@/utils/search';

/**
 * "HOMES PICKED FOR YOU" — four short questions, then the recommendations (app/(main)/recommend.tsx):
 *   1 Budget (your share)   2 Where   3 Which university to be close to   4 Who will live there + kind of place
 * Each answer feeds the ranking on the server (GET /api/listings/recommended?basedOn=answers):
 * budget +40, area +25, near the university +20, recently confirmed +10, big enough for the group +5.
 * Saved profile values are offered as labelled shortcuts only; the answers are never saved to the profile.
 */

export const RECOMMEND_STEPS = 4;
const BUDGETS = [
  { key: 'b1', max: 200_000 },
  { key: 'b2', min: 200_000, max: 350_000 },
  { key: 'b3', min: 350_000, max: 500_000 },
  { key: 'b4', min: 500_000 },
];

function parseAmount(text: string): number | undefined {
  const digits = text.replace(/[^0-9]/g, '');
  return digits ? Number(digits) : undefined;
}

type Props = {
  startStep?: number;
  editing?: boolean;
  initial?: RecommendCriteria;
  onFinish: (answers: RecommendCriteria) => void;
  onCancel?: () => void;
};

export function RecommendWizard({ startStep = 1, editing = false, initial, onFinish, onCancel }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  // First time: start from the student's own university (shown as "yours"); they can change it.
  const [draft, setDraft] = useState<RecommendCriteria>(() => initial ?? { universityId: user?.universityId ?? undefined });
  const [step, setStep] = useState(Math.min(RECOMMEND_STEPS, Math.max(1, startStep)));
  const [budgetChoice, setBudgetChoice] = useState<string | undefined>(() => {
    if (draft.budgetMin == null && draft.budgetMax == null) return initial ? 'none' : undefined;
    return BUDGETS.find((b) => b.min === draft.budgetMin && b.max === draft.budgetMax)?.key ?? 'custom';
  });
  const [areasMode, setAreasMode] = useState<'any' | 'pick' | undefined>(() =>
    draft.areaIds?.length ? 'pick' : initial ? 'any' : undefined,
  );

  const neighborhoods = useGetNeighborhoods({ query: { queryKey: getGetNeighborhoodsQueryKey(), staleTime: 60 * 60_000 } });
  const universities = useGetUniversities({ query: { queryKey: getGetUniversitiesQueryKey(), staleTime: 60 * 60_000 } });
  const profile = useGetMyRoommateProfile({
    query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false, enabled: user?.role === 'student' },
  });
  const saved = profile.data;

  const set = (changes: Partial<RecommendCriteria>) => setDraft((d) => ({ ...d, ...changes }));
  const next = () => (editing || step === RECOMMEND_STEPS ? onFinish(draft) : setStep(step + 1));
  const canStepBack = step > 1 && !(editing && step === startStep);
  const last = editing || step === RECOMMEND_STEPS;
  const frame = {
    step, onBack: canStepBack ? () => setStep(step - 1) : onCancel, onClose: onCancel, next,
    primaryLabel: editing ? t('find.update') : step === RECOMMEND_STEPS ? t('recommend.show') : t('find.continue'),
    primaryIcon: last ? ('star' as const) : ('arrow-right' as const),
  };
  // Skip = no preference for this question.
  const skip = (clear: Partial<RecommendCriteria>, extra?: () => void) =>
    editing ? undefined : () => {
      extra?.();
      if (step === RECOMMEND_STEPS) onFinish({ ...draft, ...clear });
      else {
        set(clear);
        setStep(step + 1);
      }
    };

  // ------------------------------------------------------------ step 1: budget
  if (step === 1) {
    const invalid = draft.budgetMin != null && draft.budgetMax != null && draft.budgetMin > draft.budgetMax;
    const choose = (key: string, min?: number, max?: number) => {
      setBudgetChoice(key);
      set({ budgetMin: min, budgetMax: max });
    };
    return (
      <Frame {...frame} title={t('recommend.budgetTitle')} hint={t('recommend.budgetHint')} primaryDisabled={invalid || !budgetChoice}
        onSkip={skip({ budgetMin: undefined, budgetMax: undefined }, () => setBudgetChoice('none'))}>
        {saved ? (
          <OptionCard testID="rec-budget-profile" icon="user" title={t('find.usualBudget')}
            description={`${formatRent(saved.budgetMin, 'IQD')} – ${formatRent(saved.budgetMax, 'IQD')}`} badge={t('find.fromProfile')}
            selected={budgetChoice === 'profile'} onPress={() => choose('profile', saved.budgetMin, saved.budgetMax)} />
        ) : null}
        {BUDGETS.map((range) => (
          <OptionCard key={range.key} testID={`rec-budget-${range.key}`} icon="dollar-sign"
            title={range.min != null && range.max != null
              ? `${formatRent(range.min, 'IQD')} – ${formatRent(range.max, 'IQD')}`
              : range.max != null ? t('find.chip.under', { amount: formatRent(range.max, 'IQD') }) : t('find.chip.from', { amount: formatRent(range.min!, 'IQD') })}
            selected={budgetChoice === range.key} onPress={() => choose(range.key, range.min, range.max)} />
        ))}
        <OptionCard testID="rec-budget-custom" icon="edit-3" title={t('find.home.customBudget')} selected={budgetChoice === 'custom'}
          onPress={() => setBudgetChoice('custom')} />
        {budgetChoice === 'custom' ? (
          <View style={[styles.row, styles.nested]}>
            <View style={styles.flex}>
              <FormField testID="rec-min" label={t('listings.filter.minPrice')} keyboardType="number-pad"
                value={draft.budgetMin != null ? draft.budgetMin.toLocaleString('en-US') : ''} onChangeText={(v) => set({ budgetMin: parseAmount(v) })} />
            </View>
            <View style={styles.flex}>
              <FormField testID="rec-max" label={t('listings.filter.maxPrice')} keyboardType="number-pad"
                value={draft.budgetMax != null ? draft.budgetMax.toLocaleString('en-US') : ''} onChangeText={(v) => set({ budgetMax: parseAmount(v) })} />
            </View>
          </View>
        ) : null}
        {invalid ? <Text style={[styles.error, { color: colors.destructive }]}>{t('find.home.budgetOrder')}</Text> : null}
        <OptionCard testID="rec-budget-none" icon="minus-circle" title={t('find.home.noBudget')} selected={budgetChoice === 'none'}
          onPress={() => choose('none')} />
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 2: where
  if (step === 2) {
    const savedAreas = saved?.preferredNeighborhoods ?? [];
    const sameAsSaved = savedAreas.length > 0 && savedAreas.length === (draft.areaIds?.length ?? 0)
      && savedAreas.every((n) => draft.areaIds?.includes(n.id));
    return (
      <Frame {...frame} title={t('recommend.whereTitle')} hint={t('recommend.whereHint')}
        primaryDisabled={!areasMode || (areasMode === 'pick' && !draft.areaIds?.length)}
        onSkip={skip({ areaIds: undefined }, () => setAreasMode('any'))}>
        <OptionCard testID="rec-areas-any" icon="globe" title={t('find.home.anywhere')} description={t('recommend.anywhereHint')}
          selected={areasMode === 'any'} onPress={() => { setAreasMode('any'); set({ areaIds: undefined }); }} />
        {savedAreas.length ? (
          <OptionCard testID="rec-areas-profile" icon="user" title={t('recommend.myAreas')}
            description={savedAreas.map((n) => n.nameEn).join(', ')} badge={t('find.fromProfile')}
            selected={areasMode === 'pick' && sameAsSaved}
            onPress={() => { setAreasMode('pick'); set({ areaIds: savedAreas.map((n) => n.id) }); }} />
        ) : null}
        <OptionCard testID="rec-areas-pick" icon="map-pin" title={t('find.roommate.areas')} description={t('find.roommate.areasHint')}
          selected={areasMode === 'pick' && !sameAsSaved} onPress={() => setAreasMode('pick')} />
        {areasMode === 'pick' ? (
          <View style={styles.nested}>
            <ChipMultiSelect testID="rec-areas" values={draft.areaIds ?? []} onChange={(areaIds) => set({ areaIds })}
              options={(neighborhoods.data ?? []).map((n) => ({ value: n.id, label: n.nameEn }))} />
          </View>
        ) : null}
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 3: university
  if (step === 3) {
    return (
      <Frame {...frame} title={t('recommend.universityTitle')} hint={t('recommend.universityHint')}
        onSkip={skip({ universityId: null })}>
        {(universities.data ?? []).map((u) => (
          <OptionCard key={u.id} testID={`rec-university-${u.id}`} icon="book-open" title={u.shortName} description={u.nameEn}
            badge={u.id === user?.universityId ? t('find.yours') : undefined}
            selected={draft.universityId === u.id} onPress={() => set({ universityId: u.id })} />
        ))}
        <OptionCard testID="rec-university-none" icon="minus-circle" title={t('recommend.noUniversity')}
          selected={draft.universityId === null} onPress={() => set({ universityId: null })} />
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 4: who + what kind of place
  return (
    <Frame {...frame} title={t('recommend.whoTitle')} hint={t('recommend.whoHint')}
      onSkip={skip({ groupSize: undefined, type: undefined })}>
      <WizardSection title={t('recommend.people')} hint={t('find.home.peopleHint')}>
        <AnyChips testID="rec-people" anyLabel={t('recommend.justMe')} value={draft.groupSize && draft.groupSize > 1 ? draft.groupSize : undefined}
          options={[2, 3, 4].map((n) => ({ value: n, label: n === 4 ? '4+' : String(n) }))} onChange={(groupSize) => set({ groupSize: groupSize ?? 1 })} />
      </WizardSection>
      <WizardSection title={t('recommend.kind')}>
        <AnyChips testID="rec-type" anyLabel={t('find.any')} value={draft.type} onChange={(type) => set({ type })}
          options={LISTING_TYPES.map((value) => ({ value, label: t(`listings.type.${value}`) }))} />
      </WizardSection>
      <View style={[styles.note, { backgroundColor: colors.secondary }]}>
        <Text style={[styles.noteText, { color: colors.secondaryForeground }]}>{t('recommend.howRanked')}</Text>
      </View>
    </Frame>
  );
}

// The shared frame for every step (declared outside the wizard so inputs keep their focus).
function Frame(props: {
  step: number; title: string; hint?: string; onBack?: () => void; onClose?: () => void; next: () => void;
  primaryLabel: string; primaryIcon: 'star' | 'arrow-right'; primaryDisabled?: boolean; onSkip?: () => void; children: React.ReactNode;
}) {
  return (
    <WizardLayout embedded step={props.step} total={RECOMMEND_STEPS} title={props.title} hint={props.hint} onBack={props.onBack}
      onClose={props.onClose} primaryLabel={props.primaryLabel} primaryIcon={props.primaryIcon}
      primaryDisabled={props.primaryDisabled} onPrimary={props.next} onSkip={props.onSkip}>
      {props.children}
    </WizardLayout>
  );
}

const styles = StyleSheet.create({
  nested: { paddingLeft: 8, gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  note: { borderRadius: 14, padding: 13, marginTop: 8 },
  noteText: { fontFamily: 'Inter_500Medium', fontSize: 12.5, lineHeight: 18 },
});
