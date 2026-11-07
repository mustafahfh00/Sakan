import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetMyRoommateProfileQueryKey,
  getPreviewRoommatesQueryKey,
  getSearchRoommatesQueryKey,
  useGetMyRoommateProfile,
  usePreviewRoommates,
  useSearchRoommates,
  type RoommateMatch,
} from '@workspace/api-client-react';
import { openAuth } from '@/components/AuthGate';
import { PrimaryButton } from '@/components/PrimaryButton';
import { RoommateCard } from '@/components/RoommateCard';
import { useAuth } from '@/contexts/AuthContext';
import { useSearch } from '@/contexts/SearchContext';
import { useColors } from '@/hooks/useColors';
import { usePlaceNames } from '@/hooks/usePlaceNames';
import { getErrorMessage } from '@/utils/errors';
import { roommateChips, roommateParams, roommatePreviewParams, type RoommateChip } from '@/utils/search';

type Icon = React.ComponentProps<typeof Feather>['name'];

/**
 * ROOMMATES TAB.
 *   No search yet            → a guided start ("Answer 4 quick questions") + how matching works.
 *   Guest                    → how many students fit the search (numbers only — nobody's profile is shown
 *                              to visitors) and an invitation to sign up to see them.
 *   Student without profile  → the same numbers + one clear next step: create the roommate profile
 *                              (it holds YOUR habits, which the score compares). The search is kept.
 *   Student with profile     → matches, best first, with % score and reasons. The search criteria
 *                              (chips) change the ranking for this search only; the profile is untouched.
 */
export default function RoommatesTab() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, token } = useAuth();
  const search = useSearch();
  const places = usePlaceNames();
  const criteria = search.roommate;
  const started = search.roommateMode !== 'none';
  const isGuest = !token;
  const isStudent = user?.role === 'student';
  const chips = useMemo(() => roommateChips(criteria, t, places), [criteria, t, places]);

  // 1) Do I have a roommate profile? (students only)  2) Only if yes → search for matches.
  const profile = useGetMyRoommateProfile({
    query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false, enabled: Boolean(token) && isStudent },
  });
  const noProfile = (profile.error as { status?: number } | null)?.status === 404;
  const params = useMemo(() => ({ ...roommateParams(criteria), limit: 50 }), [criteria]);
  const matches = useSearchRoommates(params, {
    query: { queryKey: getSearchRoommatesQueryKey(params), enabled: started && profile.isSuccess },
  });
  // Public counts for guests and for students who haven't made a profile yet.
  const previewParams = useMemo(() => roommatePreviewParams(criteria, user?.universityId), [criteria, user?.universityId]);
  const preview = usePreviewRoommates(previewParams, {
    query: { queryKey: getPreviewRoommatesQueryKey(previewParams), enabled: started && (isGuest || noProfile) },
  });

  const open = useCallback((userId: string) => router.push(`/roommates/${userId}`), []);
  const renderItem = useCallback(({ item }: { item: RoommateMatch }) => <RoommateCard match={item} onPress={open} />, [open]);
  const editStep = (chip: RoommateChip) => router.push(`/find/roommate?step=${chip.step}&edit=1`);
  const remove = (chip: RoommateChip) => search.setRoommate({ ...criteria, ...chip.remove }, 'guided');

  const title = (
    <View style={styles.titleRow}>
      <Text style={[styles.title, { color: colors.foreground }]}>{t('roommates.title')}</Text>
      {started ? (
        <Pressable testID="roommates-new-search" accessibilityRole="button" onPress={() => router.push('/find/roommate')}
          style={[styles.newSearch, { borderColor: colors.primary }]}>
          <Feather name="refresh-cw" size={13} color={colors.primary} />
          <Text style={[styles.newSearchText, { color: colors.primary }]}>{t('homes.newSearch')}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const criteriaBar = (
    <View style={styles.criteria}>
      <Text style={[styles.label, { color: colors.mutedForeground }]}>{chips.length ? t('homes.yourSearch') : t('roommates.allMatches')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {chips.map((chip) => (
          <View key={chip.key} style={[styles.chip, { backgroundColor: colors.secondary, borderColor: colors.primary + '33' }]}>
            <Pressable testID={`rm-chip-${chip.key}`} accessibilityRole="button" onPress={() => editStep(chip)} style={styles.chipLabel}>
              <Text style={[styles.chipText, { color: colors.primary }]}>{chip.label}</Text>
            </Pressable>
            <Pressable testID={`rm-chip-remove-${chip.key}`} accessibilityRole="button" accessibilityLabel={t('homes.remove', { label: chip.label })}
              onPress={() => remove(chip)} hitSlop={8} style={styles.chipX}>
              <Feather name="x" size={13} color={colors.primary} />
            </Pressable>
          </View>
        ))}
        <Pressable testID="rm-edit" accessibilityRole="button" onPress={() => router.push('/find/roommate?step=4&edit=1')}
          style={[styles.chip, styles.editChip, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="sliders" size={13} color={colors.foreground} />
          <Text style={[styles.chipText, { color: colors.foreground }]}>{t('roommates.whatMatters')}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );

  // ------------------------------------------------------------ owners
  if (token && !isStudent) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <View style={styles.page}>
          {title}
          <Notice icon="info" text={t('roommates.studentsOnly')} />
        </View>
      </SafeAreaView>
    );
  }

  // ------------------------------------------------------------ no search yet: guided start
  if (!started) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={[styles.page, { paddingBottom: 40 }]}>
          {title}
          <View style={[styles.intro, { backgroundColor: colors.primary }]}>
            <Feather name="users" size={28} color={colors.accent} />
            <Text style={[styles.introTitle, { color: colors.primaryForeground }]}>{t('roommates.startTitle')}</Text>
            <Text style={[styles.introBody, { color: colors.primaryForeground }]}>{t('roommates.startBody')}</Text>
            <Pressable testID="roommates-start" accessibilityRole="button" onPress={() => router.push('/find/roommate')}
              style={[styles.introButton, { backgroundColor: colors.accent }]}>
              <Text style={[styles.introButtonText, { color: colors.accentForeground }]}>{t('homes.start')}</Text>
              <Feather name="arrow-right" size={17} color={colors.accentForeground} />
            </Pressable>
          </View>
          <Text style={[styles.howTitle, { color: colors.foreground }]}>{t('roommates.howTitle')}</Text>
          <How icon="message-square" text={t('roommates.how1')} />
          <How icon="sliders" text={t('roommates.how2')} />
          <How icon="check-circle" text={t('roommates.how3')} />
          {profile.isSuccess ? (
            <Pressable testID="roommates-browse-all" accessibilityRole="button" onPress={() => search.setRoommate({}, 'browse')} style={styles.browse}>
              <Text style={[styles.link, { color: colors.primary }]}>{t('roommates.seeAll')}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ------------------------------------------------------------ guest, or student without a profile: counts only
  if (isGuest || noProfile) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={[styles.page, { paddingBottom: 40 }]}>
          {title}
          {criteriaBar}
          <View testID="roommates-preview" style={[styles.previewCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {preview.isLoading ? (
              <ActivityIndicator color={colors.primary} />
            ) : preview.data ? (
              <>
                <Text style={[styles.bigNumber, { color: colors.primary }]}>{preview.data.matching}</Text>
                <Text style={[styles.previewText, { color: colors.cardForeground }]}>
                  {t('roommates.previewMatching', { count: preview.data.matching, total: preview.data.activeStudents })}
                </Text>
              </>
            ) : (
              <Text style={[styles.previewText, { color: colors.mutedForeground }]}>{getErrorMessage(preview.error, t('common.somethingWentWrong'))}</Text>
            )}
          </View>

          {isGuest ? (
            <View style={styles.nextStep}>
              <Text style={[styles.nextTitle, { color: colors.foreground }]}>{t('roommates.guestNextTitle')}</Text>
              <Text style={[styles.nextBody, { color: colors.mutedForeground }]}>{t('roommates.guestNextBody')}</Text>
              <PrimaryButton testID="roommates-guest-register" title={t('gate.createAccount')} icon="user-plus"
                onPress={() => openAuth('register', { reason: t('gate.reason.seeRoommates'), returnTo: '/roommates' })} />
              <Pressable testID="roommates-guest-login" accessibilityRole="button" style={[styles.secondary, { borderColor: colors.border }]}
                onPress={() => openAuth('login', { reason: t('gate.reason.seeRoommates'), returnTo: '/roommates' })}>
                <Text style={[styles.secondaryText, { color: colors.primary }]}>{t('gate.haveAccount')}</Text>
              </Pressable>
              <Text style={[styles.privacy, { color: colors.mutedForeground }]}>{t('roommates.privacyNote')}</Text>
            </View>
          ) : (
            <View style={styles.nextStep}>
              <Text style={[styles.nextTitle, { color: colors.foreground }]}>{t('roommates.profileNextTitle')}</Text>
              <Text style={[styles.nextBody, { color: colors.mutedForeground }]}>{t('roommates.profileNextBody')}</Text>
              <PrimaryButton testID="create-roommate-profile" title={t('roommates.create')} icon="user-check"
                onPress={() => router.push('/roommates/profile')} />
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ------------------------------------------------------------ student: loading / error
  if (profile.isLoading || profile.isError) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <View style={styles.page}>
          {title}
          {profile.isLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
          ) : (
            <Notice icon="wifi-off" text={getErrorMessage(profile.error, t('common.somethingWentWrong'))} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  // ------------------------------------------------------------ student with profile: matches
  const total = matches.data?.total ?? 0;
  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <FlatList
        data={matches.data?.items ?? []}
        keyExtractor={(item) => item.user.id}
        renderItem={renderItem}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        contentContainerStyle={[styles.page, { paddingBottom: Math.max(insets.bottom, 18) + 90 }]}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 14 }}>
            {title}
            {criteriaBar}
            {profile.data && !profile.data.isActive ? <Notice icon="eye-off" text={t('roommates.hiddenProfile')} /> : null}
            <View style={styles.countRow}>
              <Text testID="roommates-count" style={[styles.count, { color: colors.foreground }]}>
                {matches.data ? t('roommates.count', { count: total }) : ' '}
              </Text>
              <Pressable testID="edit-roommate-profile" accessibilityRole="button" onPress={() => router.push('/roommates/profile')} hitSlop={6}>
                <Text style={[styles.smallLink, { color: colors.primary }]}>{t('roommates.editProfile')}</Text>
              </Pressable>
            </View>
            <Text style={[styles.scoreNote, { color: colors.mutedForeground }]}>{t('roommates.scoreNote')}</Text>
          </View>
        }
        ListEmptyComponent={
          matches.isLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />
          ) : (
            <View style={styles.empty}>
              <Feather name="users" size={26} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {matches.isError ? getErrorMessage(matches.error, t('common.somethingWentWrong')) : t('roommates.empty')}
              </Text>
              <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>
                {chips.length ? t('roommates.emptyWithCriteria') : t('roommates.emptyHint')}
              </Text>
              {chips.slice(0, 3).map((chip) => (
                <Pressable key={chip.key} testID={`rm-empty-remove-${chip.key}`} accessibilityRole="button" onPress={() => remove(chip)}
                  style={[styles.relax, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Feather name="minus-circle" size={14} color={colors.primary} />
                  <Text style={[styles.relaxText, { color: colors.primary }]}>{t('homes.withoutChip', { label: chip.label })}</Text>
                </Pressable>
              ))}
            </View>
          )
        }
        refreshControl={<RefreshControl refreshing={matches.isRefetching} onRefresh={() => void matches.refetch()} tintColor={colors.primary} />}
      />
    </SafeAreaView>
  );
}

// A small grey message box with an icon.
function Notice({ icon, text }: { icon: Icon; text: string }) {
  const colors = useColors();
  return (
    <View style={[styles.notice, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Feather name={icon} size={16} color={colors.primary} />
      <Text style={[styles.noticeText, { color: colors.cardForeground }]}>{text}</Text>
    </View>
  );
}

// One line of "How matching works".
function How({ icon, text }: { icon: Icon; text: string }) {
  const colors = useColors();
  return (
    <View style={styles.how}>
      <View style={[styles.howIcon, { backgroundColor: colors.secondary }]}>
        <Feather name={icon} size={15} color={colors.primary} />
      </View>
      <Text style={[styles.howText, { color: colors.cardForeground }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingTop: 14, gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: -0.7 },
  newSearch: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 7 },
  newSearchText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  criteria: { gap: 8 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
  chips: { gap: 7, paddingRight: 8, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 17, minHeight: 34 },
  chipLabel: { paddingLeft: 12, paddingRight: 4, paddingVertical: 7 },
  chipX: { paddingLeft: 3, paddingRight: 10, paddingVertical: 7 },
  chipText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  editChip: { gap: 6, paddingHorizontal: 12 },
  intro: { padding: 20, gap: 10, borderRadius: 24 },
  introTitle: { fontFamily: 'Inter_700Bold', fontSize: 21, lineHeight: 27 },
  introBody: { fontFamily: 'Inter_400Regular', fontSize: 13.5, lineHeight: 20, opacity: 0.9 },
  introButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, marginTop: 6 },
  introButtonText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  howTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, marginTop: 6 },
  how: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  howIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  howText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
  browse: { alignSelf: 'center', paddingVertical: 10 },
  link: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  previewCard: { borderWidth: 1, borderRadius: 20, padding: 18, alignItems: 'center', gap: 6 },
  bigNumber: { fontFamily: 'Inter_700Bold', fontSize: 40, letterSpacing: -1 },
  previewText: { fontFamily: 'Inter_500Medium', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  nextStep: { gap: 10 },
  nextTitle: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  nextBody: { fontFamily: 'Inter_400Regular', fontSize: 13.5, lineHeight: 20 },
  secondary: { minHeight: 52, borderWidth: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  privacy: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17, textAlign: 'center' },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  smallLink: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  scoreNote: { fontFamily: 'Inter_400Regular', fontSize: 11.5, lineHeight: 16 },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderWidth: 1, borderRadius: 14, padding: 13 },
  noticeText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
  empty: { alignItems: 'center', gap: 9, paddingVertical: 30 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, textAlign: 'center' },
  emptyHint: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  relax: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 9 },
  relaxText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});
