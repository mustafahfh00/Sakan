import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetMyRoommateProfileQueryKey,
  getSearchRoommatesQueryKey,
  useGetMyRoommateProfile,
  useSearchRoommates,
  type RoommateMatch,
  type Situation,
} from '@workspace/api-client-react';
import { ChipSelect } from '@/components/ChipSelect';
import { PrimaryButton } from '@/components/PrimaryButton';
import { RoommateCard } from '@/components/RoommateCard';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';

/**
 * ROOMMATES TAB: compatible students, best match first, with their % score.
 * Only for students. If I have no roommate profile yet (server answers 404), it asks me to
 * create one first — the score needs my profile to compare with.
 */
export default function RoommatesTab() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const isStudent = user?.role === 'student';
  const [situation, setSituation] = useState<Situation | null>(null);

  // 1) Do I have a roommate profile?  2) Only if yes → search for matches (enabled: profile.isSuccess).
  const profile = useGetMyRoommateProfile({
    query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false, enabled: isStudent },
  });
  const params = { situation: situation ?? undefined, limit: 50 };
  const matches = useSearchRoommates(params, {
    query: { queryKey: getSearchRoommatesQueryKey(params), enabled: profile.isSuccess },
  });
  const open = useCallback((userId: string) => router.push(`/roommates/${userId}`), []);
  const renderItem = useCallback(({ item }: { item: RoommateMatch }) => <RoommateCard match={item} onPress={open} />, [open]);
  const noProfile = (profile.error as { status?: number } | null)?.status === 404;

  const heading = (
    <View style={styles.header}>
      <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>SAKAN · SULAIMANI</Text>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.foreground }]}>{t('roommates.title')}</Text>
        {profile.isSuccess ? (
          <Pressable
            testID="edit-roommate-profile"
            accessibilityRole="button"
            onPress={() => router.push('/roommates/profile')}
            style={[styles.editButton, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Feather name="sliders" size={14} color={colors.primary} />
            <Text style={[styles.editText, { color: colors.primary }]}>{t('roommates.editProfile')}</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{t('roommates.subtitle')}</Text>
    </View>
  );

  if (!isStudent || profile.isLoading || noProfile || (profile.isError && !noProfile)) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <View style={styles.page}>
          {heading}
          {!isStudent ? (
            <Notice icon="info" text={t('roommates.studentsOnly')} />
          ) : profile.isLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
          ) : noProfile ? (
            <View style={[styles.intro, { backgroundColor: colors.primary, borderRadius: colors.radius + 10 }]}>
              <Feather name="users" size={30} color={colors.primaryForeground} />
              <Text style={[styles.introTitle, { color: colors.primaryForeground }]}>{t('roommates.createTitle')}</Text>
              <Text style={[styles.introBody, { color: colors.primaryForeground }]}>{t('roommates.createBody')}</Text>
              <Pressable
                testID="create-roommate-profile"
                accessibilityRole="button"
                onPress={() => router.push('/roommates/profile')}
                style={[styles.introButton, { backgroundColor: colors.accent }]}
              >
                <Text style={[styles.introButtonText, { color: colors.accentForeground }]}>{t('roommates.create')}</Text>
              </Pressable>
            </View>
          ) : (
            <Notice icon="wifi-off" text={getErrorMessage(profile.error, t('common.somethingWentWrong'))} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <FlatList
        data={matches.data?.items ?? []}
        keyExtractor={(item) => item.user.id}
        renderItem={renderItem}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        contentContainerStyle={[styles.page, { paddingBottom: Math.max(insets.bottom, 18) + 90 }]}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 14 }}>
            {heading}
            {profile.data && !profile.data.isActive ? <Notice icon="eye-off" text={t('roommates.hiddenProfile')} /> : null}
            <ChipSelect
              testID="roommates-situation"
              options={[
                { value: 'all' as const, label: t('roommates.filterAll') },
                { value: 'need_place' as const, label: t('roommates.situation.need_place') },
                { value: 'have_place' as const, label: t('roommates.situation.have_place') },
              ]}
              value={situation ?? 'all'}
              onChange={(value) => setSituation(value === 'all' || value == null ? null : value)}
            />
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
              <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{t('roommates.emptyHint')}</Text>
            </View>
          )
        }
        refreshControl={
          <RefreshControl refreshing={matches.isRefetching} onRefresh={() => void matches.refetch()} tintColor={colors.primary} />
        }
      />
    </SafeAreaView>
  );
}

// A small grey message box with an icon (e.g. "Create your roommate profile first").
function Notice({ icon, text }: { icon: React.ComponentProps<typeof Feather>['name']; text: string }) {
  const colors = useColors();
  return (
    <View style={[styles.notice, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Feather name={icon} size={16} color={colors.primary} />
      <Text style={[styles.noticeText, { color: colors.cardForeground }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingTop: 14, gap: 14 },
  header: { gap: 6 },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: -0.7 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 8 },
  editText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  intro: { padding: 20, gap: 10, marginTop: 6 },
  introTitle: { fontFamily: 'Inter_700Bold', fontSize: 20 },
  introBody: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20, opacity: 0.9 },
  introButton: { alignSelf: 'flex-start', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 11, marginTop: 6 },
  introButtonText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderWidth: 1, borderRadius: 14, padding: 13 },
  noticeText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 36 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, textAlign: 'center' },
  emptyHint: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
