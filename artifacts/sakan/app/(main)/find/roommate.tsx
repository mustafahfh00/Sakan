import { Stack, router, useLocalSearchParams } from 'expo-router';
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
import { ChipMultiSelect, ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { AnyChips, OptionCard, WizardLayout, WizardSection, leaveWizard } from '@/components/Wizard';
import { useAuth } from '@/contexts/AuthContext';
import { useSearch } from '@/contexts/SearchContext';
import { useColors } from '@/hooks/useColors';
import { formatRent } from '@/utils/listings';
import type { RoommateCriteria } from '@/utils/search';

/**
 * "FIND A ROOMMATE" — the guided roommate search:
 *   1 Your housing situation   2 Budget   3 Area or university   4 What matters in a roommate
 * The answers belong to THIS search only. They rank and filter the matches on the Roommates tab,
 * but never change the student's roommate profile (which describes them to others).
 *
 * ?step=4&edit=1 opens one step to change a single answer from the results screen.
 */

const TOTAL = 4;
const SITUATIONS = [
  { value: 'have_place', icon: 'home' },
  { value: 'need_place', icon: 'search' },
  { value: 'flexible', icon: 'shuffle' },
] as const;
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

export default function FindRoommateScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const params = useLocalSearchParams<{ step?: string; edit?: string }>();
  const editing = params.edit === '1';
  const startStep = Math.min(TOTAL, Math.max(1, Number(params.step) || 1));
  const { roommate, setRoommate } = useSearch();
  const { user, token } = useAuth();
  const [draft, setDraft] = useState<RoommateCriteria>(() => (editing ? roommate : {}));
  const [step, setStep] = useState(startStep);
  const [budgetChoice, setBudgetChoice] = useState<string | undefined>(() => {
    const c = editing ? roommate : {};
    if (c.budgetMin == null && c.budgetMax == null) return undefined;
    return BUDGETS.find((b) => b.min === c.budgetMin && b.max === c.budgetMax)?.key ?? 'custom';
  });

  const neighborhoods = useGetNeighborhoods({ query: { queryKey: getGetNeighborhoodsQueryKey(), staleTime: 60 * 60_000 } });
  const universities = useGetUniversities({ query: { queryKey: getGetUniversitiesQueryKey(), staleTime: 60 * 60_000 } });
  const profile = useGetMyRoommateProfile({
    query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false, enabled: Boolean(token) && user?.role === 'student' },
  });
  const myUniversity = universities.data?.find((u) => u.id === user?.universityId);

  const set = (changes: Partial<RoommateCriteria>) => setDraft((d) => ({ ...d, ...changes }));
  const finish = (criteria: RoommateCriteria = draft) => {
    setRoommate(criteria, 'guided');
    router.dismissTo('/(tabs)/roommates');
  };
  const next = () => (editing || step === TOTAL ? finish() : setStep(step + 1));
  const back = () => (step > 1 && !(editing && step === startStep) ? setStep(step - 1) : leaveWizard());
  const primaryLabel = editing ? t('find.update') : step === TOTAL ? t('find.roommate.show') : t('find.continue');
  const primaryIcon = editing || step === TOTAL ? 'search' : 'arrow-right';

  // ------------------------------------------------------------ step 1: situation
  if (step === 1) {
    return (
      <Frame step={1} title={t('find.roommate.situationTitle')} hint={t('find.roommate.situationHint')} onBack={back} next={next}
        primaryLabel={primaryLabel} primaryIcon={primaryIcon}
        onSkip={editing ? undefined : () => { set({ situation: undefined }); setStep(2); }}>
        {SITUATIONS.map((option) => (
          <OptionCard key={option.value} testID={`find-situation-${option.value}`} icon={option.icon}
            title={t(`find.roommate.situation.${option.value}`)} description={t(`find.roommate.situationDescription.${option.value}`)}
            selected={draft.situation === option.value} onPress={() => set({ situation: option.value })} />
        ))}
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 2: budget
  if (step === 2) {
    const saved = profile.data;
    const invalid = draft.budgetMin != null && draft.budgetMax != null && draft.budgetMin > draft.budgetMax;
    const choose = (key: string, min?: number, max?: number) => {
      setBudgetChoice(key);
      set({ budgetMin: min, budgetMax: max });
    };
    return (
      <Frame step={2} title={t('find.roommate.budgetTitle')} hint={t('find.roommate.budgetHint')} onBack={back} next={next}
        primaryLabel={primaryLabel} primaryIcon={primaryIcon} primaryDisabled={invalid}
        onSkip={editing ? undefined : () => { choose('none'); setStep(3); }}>
        {saved ? (
          <OptionCard testID="find-rm-budget-profile" icon="user" title={t('find.usualBudget')}
            description={`${formatRent(saved.budgetMin, 'IQD')} – ${formatRent(saved.budgetMax, 'IQD')}`} badge={t('find.fromProfile')}
            selected={budgetChoice === 'profile'} onPress={() => choose('profile', saved.budgetMin, saved.budgetMax)} />
        ) : null}
        {BUDGETS.map((range) => (
          <OptionCard key={range.key} testID={`find-rm-budget-${range.key}`} icon="dollar-sign"
            title={range.min != null && range.max != null
              ? `${formatRent(range.min, 'IQD')} – ${formatRent(range.max, 'IQD')}`
              : range.max != null ? t('find.chip.under', { amount: formatRent(range.max, 'IQD') }) : t('find.chip.from', { amount: formatRent(range.min!, 'IQD') })}
            selected={budgetChoice === range.key} onPress={() => choose(range.key, range.min, range.max)} />
        ))}
        <OptionCard testID="find-rm-budget-custom" icon="edit-3" title={t('find.home.customBudget')} selected={budgetChoice === 'custom'}
          onPress={() => setBudgetChoice('custom')} />
        {budgetChoice === 'custom' ? (
          <View style={[styles.row, styles.nested]}>
            <View style={styles.flex}>
              <FormField testID="find-rm-min" label={t('roommates.form.budgetMin')} keyboardType="number-pad"
                value={draft.budgetMin != null ? draft.budgetMin.toLocaleString('en-US') : ''} onChangeText={(v) => set({ budgetMin: parseAmount(v) })} />
            </View>
            <View style={styles.flex}>
              <FormField testID="find-rm-max" label={t('roommates.form.budgetMax')} keyboardType="number-pad"
                value={draft.budgetMax != null ? draft.budgetMax.toLocaleString('en-US') : ''} onChangeText={(v) => set({ budgetMax: parseAmount(v) })} />
            </View>
          </View>
        ) : null}
        {invalid ? <Text style={[styles.error, { color: colors.destructive }]}>{t('find.home.budgetOrder')}</Text> : null}
        <OptionCard testID="find-rm-budget-none" icon="minus-circle" title={t('find.roommate.noBudget')} selected={budgetChoice === 'none'}
          onPress={() => choose('none')} />
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 3: where
  if (step === 3) {
    const where = draft.where ?? 'any';
    // Signed-in students compare with their own university; guests can pick one.
    const universityLabel = myUniversity ? t('find.roommate.atUniversity', { name: myUniversity.shortName }) : t('find.roommate.atAUniversity');
    const incomplete = (where === 'areas' && !draft.areaIds?.length) || (where === 'university' && !myUniversity && draft.universityId == null);
    return (
      <Frame step={3} title={t('find.roommate.whereTitle')} hint={t('find.roommate.whereHint')} onBack={back} next={next}
        primaryLabel={primaryLabel} primaryIcon={primaryIcon} primaryDisabled={incomplete}
        onSkip={editing ? undefined : () => { set({ where: undefined, areaIds: undefined, universityId: undefined }); setStep(4); }}>
        <OptionCard testID="find-rm-where-any" icon="globe" title={t('find.home.anywhere')} description={t('find.roommate.anywhereHint')}
          selected={where === 'any'} onPress={() => set({ where: 'any', areaIds: undefined, universityId: undefined })} />
        <OptionCard testID="find-rm-where-areas" icon="map-pin" title={t('find.roommate.areas')} description={t('find.roommate.areasHint')}
          selected={where === 'areas'} onPress={() => set({ where: 'areas', universityId: undefined })} />
        {where === 'areas' ? (
          <View style={styles.nested}>
            <ChipMultiSelect testID="find-rm-areas" values={draft.areaIds ?? []} onChange={(areaIds) => set({ areaIds })}
              options={(neighborhoods.data ?? []).map((n) => ({ value: n.id, label: n.nameEn }))} />
          </View>
        ) : null}
        {user?.role !== 'owner' ? (
          <OptionCard testID="find-rm-where-university" icon="book-open" title={universityLabel} description={t('find.roommate.universityHint')}
            selected={where === 'university'} onPress={() => set({ where: 'university', areaIds: undefined })} />
        ) : null}
        {where === 'university' && !myUniversity ? (
          <View style={styles.nested}>
            <ChipSelect testID="find-rm-university" options={(universities.data ?? []).map((u) => ({ value: u.id, label: u.shortName }))}
              value={draft.universityId} onChange={(id) => id != null && set({ universityId: id })} />
          </View>
        ) : null}
      </Frame>
    );
  }

  // ------------------------------------------------------------ step 4: what matters
  const any = t('find.roommate.doesntMatter');
  return (
    <Frame step={4} title={t('find.roommate.mattersTitle')} hint={t('find.roommate.mattersHint')} onBack={back} next={next}
      primaryLabel={editing ? t('find.update') : t('find.roommate.show')} primaryIcon="search"
      onSkip={editing ? undefined : () => finish({ ...draft, smoking: undefined, sleepSchedule: undefined, minCleanliness: undefined, guests: undefined, quietStudy: undefined, noPets: undefined })}>
      <WizardSection title={t('roommates.form.smoking')}>
        <AnyChips testID="find-rm-smoking" anyLabel={any} value={draft.smoking} onChange={(smoking) => set({ smoking })}
          options={(['no', 'outside'] as const).map((value) => ({ value, label: t(`find.roommate.smoking.${value}`) }))} />
      </WizardSection>
      <WizardSection title={t('roommates.form.sleep')}>
        <AnyChips testID="find-rm-sleep" anyLabel={any} value={draft.sleepSchedule} onChange={(sleepSchedule) => set({ sleepSchedule })}
          options={(['early', 'late'] as const).map((value) => ({ value, label: t(`find.roommate.sleep.${value}`) }))} />
      </WizardSection>
      <WizardSection title={t('find.roommate.tidiness')}>
        <AnyChips testID="find-rm-clean" anyLabel={any} value={draft.minCleanliness} onChange={(minCleanliness) => set({ minCleanliness })}
          options={[{ value: 4, label: t('find.roommate.veryTidy') }, { value: 3, label: t('find.roommate.fairlyTidy') }]} />
      </WizardSection>
      <WizardSection title={t('roommates.form.guests')}>
        <AnyChips testID="find-rm-guests" anyLabel={any} value={draft.guests} onChange={(guests) => set({ guests })}
          options={(['rarely', 'sometimes'] as const).map((value) => ({ value, label: t(`find.roommate.guests.${value}`) }))} />
      </WizardSection>
      <WizardSection title={t('roommates.form.studyNoise')}>
        <AnyChips testID="find-rm-quiet" anyLabel={any} value={draft.quietStudy ? 'quiet' : undefined}
          onChange={(value) => set({ quietStudy: value === 'quiet' || undefined })}
          options={[{ value: 'quiet' as const, label: t('find.roommate.quiet') }]} />
      </WizardSection>
      <WizardSection title={t('roommates.form.pets')}>
        <AnyChips testID="find-rm-pets" anyLabel={any} value={draft.noPets ? 'none' : undefined}
          onChange={(value) => set({ noPets: value === 'none' || undefined })}
          options={[{ value: 'none' as const, label: t('find.roommate.noPets') }]} />
      </WizardSection>
      <View style={[styles.note, { backgroundColor: colors.secondary }]}>
        <Text style={[styles.noteText, { color: colors.secondaryForeground }]}>{t('find.roommate.profileUntouched')}</Text>
      </View>
    </Frame>
  );
}

// The shared frame for every step (declared outside the screen so inputs keep their focus).
function Frame(props: {
  step: number; title: string; hint?: string; onBack: () => void; next: () => void; primaryLabel: string;
  primaryIcon: 'search' | 'arrow-right'; primaryDisabled?: boolean; onSkip?: () => void; children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: t('find.roommate.screenTitle') }} />
      <WizardLayout step={props.step} total={TOTAL} title={props.title} hint={props.hint} onBack={props.onBack}
        onClose={leaveWizard} primaryLabel={props.primaryLabel} primaryIcon={props.primaryIcon}
        primaryDisabled={props.primaryDisabled} onPrimary={props.next} onSkip={props.onSkip}>
        {props.children}
      </WizardLayout>
    </>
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
