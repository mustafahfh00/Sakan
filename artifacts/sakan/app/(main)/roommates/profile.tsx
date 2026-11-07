import { RequireAuth } from '@/components/AuthGate';
import { zodResolver } from '@hookform/resolvers/zod';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Controller, useForm, type Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { z } from 'zod/v4';
import {
  getGetMyListingsQueryKey,
  getGetMyRoommateProfileQueryKey,
  getGetNeighborhoodsQueryKey,
  useDeleteMyRoommateProfile,
  useGetMyListings,
  useGetMyRoommateProfile,
  useGetNeighborhoods,
  useSaveMyRoommateProfile,
  type RoommateProfile,
} from '@workspace/api-client-react';
import { ChipMultiSelect, ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { confirmAction } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';

/**
 * MY ROOMMATE PROFILE SCREEN: create or edit my roommate profile — situation (have a place /
 * need a place), budget, preferred areas, move-in date, habits, interests, bio — or delete it.
 * Saved with PUT /api/me/roommate-profile. The Roommates tab compares this with other students.
 * This is "about me" (how others see me). What I'm looking for in a particular search lives in the
 * search itself (find/roommate.tsx) and never changes this profile.
 */

// The choices for each habit (shown as chips; must match the server's allowed values).
const SLEEP = ['early', 'late', 'flexible'] as const;
const SMOKING = ['no', 'outside', 'yes'] as const;
const GUESTS = ['rarely', 'sometimes', 'often'] as const;
const STUDY = ['quiet', 'dont_mind'] as const;
const COOKING = ['often', 'sometimes', 'rarely'] as const;
const PETS = ['no', 'ok'] as const;

// Mirrors RoommateProfileInput on the server (artifacts/api-server/app/schemas.py).
// The form's rules (Zod), e.g. max budget ≥ min budget, bio 10-500 characters.
// `t` gives the error messages in the app's language.
function makeSchema(t: TFunction) {
  const amount = z.string().trim().refine((v) => /^\d+$/.test(v) && Number(v) <= 100_000_000, {
    message: t('listings.validation.numberRange', { min: 0, max: '100,000,000' }),
  });
  return z
    .object({
      situation: z.enum(['have_place', 'need_place']),
      budgetMin: amount,
      budgetMax: amount,
      preferredNeighborhoodIds: z.array(z.number()).max(10),
      moveInDate: z.string().trim().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), {
        message: t('listings.validation.date'),
      }),
      roommatesWanted: z.number().int().min(1).max(5),
      sleepSchedule: z.enum(SLEEP),
      cleanliness: z.number().int().min(1).max(5),
      smoking: z.enum(SMOKING),
      guests: z.enum(GUESTS),
      studyNoise: z.enum(STUDY),
      cooking: z.enum(COOKING),
      pets: z.enum(PETS),
      interests: z.string().max(400),
      bio: z.string().trim()
        .min(10, { message: t('listings.validation.tooShort', { min: 10 }) })
        .max(500, { message: t('listings.validation.tooLong', { max: 500 }) }),
      isActive: z.boolean(),
      linkedListingId: z.string().nullable(),
    })
    .refine((v) => Number(v.budgetMax) >= Number(v.budgetMin), {
      path: ['budgetMax'],
      message: "Maximum budget can't be less than minimum budget.",
    });
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

// Starting values: my saved profile if I have one, otherwise sensible defaults.
function defaults(profile?: RoommateProfile): FormValues {
  return {
    situation: profile?.situation ?? 'need_place',
    budgetMin: String(profile?.budgetMin ?? 150000),
    budgetMax: String(profile?.budgetMax ?? 350000),
    preferredNeighborhoodIds: profile?.preferredNeighborhoods.map((n) => n.id) ?? [],
    moveInDate: profile?.moveInDate ?? new Date().toISOString().slice(0, 10),
    roommatesWanted: profile?.roommatesWanted ?? 1,
    sleepSchedule: profile?.sleepSchedule ?? 'flexible',
    cleanliness: profile?.cleanliness ?? 4,
    smoking: profile?.smoking ?? 'no',
    guests: profile?.guests ?? 'sometimes',
    studyNoise: profile?.studyNoise ?? 'quiet',
    cooking: profile?.cooking ?? 'sometimes',
    pets: profile?.pets ?? 'no',
    interests: profile?.interests.join(', ') ?? '',
    bio: profile?.bio ?? '',
    isActive: profile?.isActive ?? true,
    linkedListingId: profile?.linkedListingId ?? null,
  };
}

// Loads my profile first (404 = I don't have one yet → empty form), then shows ProfileForm.
function RoommateProfileScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const profile = useGetMyRoommateProfile({ query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false } });
  const ready = !profile.isLoading;

  return (
    <>
      <Stack.Screen options={{ title: t('roommates.form.title') }} />
      {ready ? (
        <ProfileForm profile={profile.data} />
      ) : (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
        </View>
      )}
    </>
  );
}

// The form itself.
function ProfileForm({ profile }: { profile?: RoommateProfile }) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults(profile) });
  const [serverError, setServerError] = useState<string | null>(null);
  const save = useSaveMyRoommateProfile();
  const remove = useDeleteMyRoommateProfile();
  const neighborhoods = useGetNeighborhoods({ query: { queryKey: getGetNeighborhoodsQueryKey(), staleTime: 60 * 60_000 } });
  const myListings = useGetMyListings({ query: { queryKey: getGetMyListingsQueryKey() } });
  const situation = form.watch('situation');

  const refresh = () =>
    queryClient.invalidateQueries({
      predicate: (query) => {
        const key = query.queryKey[0];
        return typeof key === 'string' && (key.startsWith('/api/roommates') || key.startsWith('/api/me/roommate') || key === '/api/listings/recommended');
      },
    });

  // SAVE button: check the form, send it to the server, refresh the roommate screens.
  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await save.mutateAsync({
        data: {
          ...values,
          budgetMin: Number(values.budgetMin),
          budgetMax: Number(values.budgetMax),
          interests: values.interests.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10),
          bio: values.bio.trim(),
          linkedListingId: values.situation === 'have_place' ? values.linkedListingId : null,
        },
      });
      await refresh();
      router.back();
    } catch (error) {
      setServerError(getErrorMessage(error, t('common.somethingWentWrong')));
    }
  });

  const label = (group: string, value: string) => t(`roommates.${group}.${value}`);

  return (
    <KeyboardAwareScrollViewCompat
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]}
      bottomOffset={80}
      keyboardShouldPersistTaps="handled"
    >
      <View testID="roommate-profile-intro" style={[styles.intro, { backgroundColor: colors.secondary }]}>
        <Feather name="info" size={15} color={colors.primary} />
        <Text style={[styles.introText, { color: colors.secondaryForeground }]}>{t('roommates.form.intro')}</Text>
      </View>

      <SectionHeading title={t('roommates.form.sectionPlans')} hint={t('roommates.form.sectionPlansHint')} />
      <Group title={t('roommates.form.situation')}>
        <Chips control={form.control} name="situation" options={(['need_place', 'have_place'] as const).map((v) => ({ value: v, label: label('situation', v) }))} />
      </Group>

      <View style={styles.row}>
        <View style={styles.flex}>
          <NumberField control={form.control} name="budgetMin" label={t('roommates.form.budgetMin')} />
        </View>
        <View style={styles.flex}>
          <NumberField control={form.control} name="budgetMax" label={t('roommates.form.budgetMax')} />
        </View>
      </View>

      <Group title={t('roommates.form.areas')}>
        {neighborhoods.isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Controller
            control={form.control}
            name="preferredNeighborhoodIds"
            render={({ field }) => (
              <ChipMultiSelect
                testID="roommate-areas"
                options={(neighborhoods.data ?? []).map((n) => ({ value: n.id, label: n.nameEn }))}
                values={field.value}
                onChange={field.onChange}
              />
            )}
          />
        )}
      </Group>

      <Controller
        control={form.control}
        name="moveInDate"
        render={({ field, fieldState }) => (
          <FormField testID="roommate-move-in" label={t('roommates.form.moveInDate')} value={field.value}
            onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} keyboardType="numbers-and-punctuation" />
        )}
      />

      <Group title={t('roommates.form.roommatesWanted')}>
        <Chips control={form.control} name="roommatesWanted" options={[1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }))} />
      </Group>
      <SectionHeading title={t('roommates.form.sectionHabits')} hint={t('roommates.form.sectionHabitsHint')} />
      <Group title={t('roommates.form.sleep')}>
        <Chips control={form.control} name="sleepSchedule" options={SLEEP.map((v) => ({ value: v, label: label('sleep', v) }))} />
      </Group>
      <Group title={t('roommates.form.cleanliness')} hint={t('roommates.form.cleanlinessHint')}>
        <Chips control={form.control} name="cleanliness" options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} />
      </Group>
      <Group title={t('roommates.form.smoking')}>
        <Chips control={form.control} name="smoking" options={SMOKING.map((v) => ({ value: v, label: label('smoking', v) }))} />
      </Group>
      <Group title={t('roommates.form.guests')}>
        <Chips control={form.control} name="guests" options={GUESTS.map((v) => ({ value: v, label: label('guests', v) }))} />
      </Group>
      <Group title={t('roommates.form.studyNoise')}>
        <Chips control={form.control} name="studyNoise" options={STUDY.map((v) => ({ value: v, label: label('studyNoise', v) }))} />
      </Group>
      <Group title={t('roommates.form.cooking')}>
        <Chips control={form.control} name="cooking" options={COOKING.map((v) => ({ value: v, label: label('cooking', v) }))} />
      </Group>
      <Group title={t('roommates.form.pets')}>
        <Chips control={form.control} name="pets" options={PETS.map((v) => ({ value: v, label: label('pets', v) }))} />
      </Group>

      <SectionHeading title={t('roommates.form.sectionAbout')} hint={t('roommates.form.sectionAboutHint')} />
      <Controller
        control={form.control}
        name="interests"
        render={({ field }) => (
          <View style={{ gap: 6 }}>
            <FormField testID="roommate-interests" label={t('roommates.form.interests')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} />
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('roommates.form.interestsHint')}</Text>
          </View>
        )}
      />
      <Controller
        control={form.control}
        name="bio"
        render={({ field, fieldState }) => (
          <FormField testID="roommate-bio" label={t('roommates.form.bio')} value={field.value} onChangeText={field.onChange}
            onBlur={field.onBlur} error={fieldState.error?.message} placeholder={t('roommates.form.bioPlaceholder')}
            multiline textAlignVertical="top" inputStyle={{ minHeight: 100, paddingTop: 12 }} />
        )}
      />

      {situation === 'have_place' && (myListings.data?.length ?? 0) > 0 ? (
        <Group title={t('roommates.form.linkedListing')}>
          <Controller
            control={form.control}
            name="linkedListingId"
            render={({ field }) => (
              <ChipSelect
                testID="roommate-linked-listing"
                options={[
                  { value: 'none', label: t('roommates.form.noListing') },
                  ...(myListings.data ?? []).map((l) => ({ value: l.id, label: l.title })),
                ]}
                value={field.value ?? 'none'}
                onChange={(value) => field.onChange(value === 'none' ? null : value)}
              />
            )}
          />
        </Group>
      ) : null}

      <Controller
        control={form.control}
        name="isActive"
        render={({ field }) => (
          <View style={[styles.switchRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <View style={styles.flex}>
              <Text style={[styles.groupTitle, { color: colors.cardForeground }]}>{t('roommates.form.active')}</Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('roommates.form.activeHint')}</Text>
            </View>
            <Switch testID="roommate-active" value={field.value} onValueChange={field.onChange}
              trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.primaryForeground} />
          </View>
        )}
      />

      {serverError ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>{serverError}</Text> : null}

      <PrimaryButton testID="roommate-save" title={t('roommates.form.save')} icon="check" loading={form.formState.isSubmitting} onPress={() => void submit()} />

      {profile ? (
        <Pressable
          testID="roommate-delete"
          accessibilityRole="button"
          onPress={() =>
            confirmAction({
              title: t('roommates.form.delete'),
              message: t('roommates.form.deleteConfirm'),
              confirmLabel: t('roommates.form.delete'),
              cancelLabel: t('common.cancel'),
              destructive: true,
              onConfirm: () =>
                void remove.mutateAsync().then(async () => {
                  await refresh();
                  router.back();
                }),
            })
          }
          style={styles.deleteButton}
        >
          <Feather name="trash-2" size={15} color={colors.destructive} />
          <Text style={[styles.deleteText, { color: colors.destructive }]}>{t('roommates.form.delete')}</Text>
        </Pressable>
      ) : null}
    </KeyboardAwareScrollViewCompat>
  );
}

type ChipField = 'situation' | 'roommatesWanted' | 'sleepSchedule' | 'cleanliness' | 'smoking' | 'guests' | 'studyNoise' | 'cooking' | 'pets';

// Form helpers: a row of choice chips, a number input, and a titled group of fields.
function Chips<K extends ChipField>({ control, name, options }: {
  control: Control<FormValues>;
  name: K;
  options: { value: FormValues[K]; label: string }[];
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <ChipSelect testID={`roommate-${name}`} options={options} value={field.value} onChange={(v) => v != null && field.onChange(v)} />
      )}
    />
  );
}

function NumberField({ control, name, label }: { control: Control<FormValues>; name: 'budgetMin' | 'budgetMax'; label: string }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormField testID={`roommate-${name}`} label={label} value={field.value} onChangeText={(v) => field.onChange(v.replace(/[^0-9]/g, ''))}
          onBlur={field.onBlur} error={fieldState.error?.message} keyboardType="number-pad" />
      )}
    />
  );
}

// A heading that splits the long form into three parts (plans · habits · about you).
function SectionHeading({ title, hint }: { title: string; hint: string }) {
  const colors = useColors();
  return (
    <View style={[styles.sectionHeading, { borderTopColor: colors.border }]}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>{hint}</Text>
    </View>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.group}>
      <Text style={[styles.groupTitle, { color: colors.cardForeground }]}>{title}</Text>
      {hint ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>{hint}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  intro: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 14, padding: 13 },
  introText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12.5, lineHeight: 18 },
  sectionHeading: { gap: 4, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  content: { padding: 20, gap: 20 },
  row: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  group: { gap: 9 },
  groupTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 13 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  deleteButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12 },
  deleteText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function RoommateProfileScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="users" title={t('roommates.form.title')} reason={t('gate.reason.roommateProfile')}>
      <RoommateProfileScreen />
    </RequireAuth>
  );
}
