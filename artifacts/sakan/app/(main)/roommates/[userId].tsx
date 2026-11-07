import { Feather } from '@expo/vector-icons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetMyRoommateProfileQueryKey,
  getGetRoommateQueryKey,
  useGetMyRoommateProfile,
  useGetRoommate,
  type RoommateProfile,
} from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useSearch } from '@/contexts/SearchContext';
import { roommateParams } from '@/utils/search';
import { ReportSheet } from '@/components/ReportSheet';
import { initials, scoreColor } from '@/components/RoommateCard';
import { useColors } from '@/hooks/useColors';
import { useOpenChat } from '@/hooks/useOpenChat';
import { getErrorMessage } from '@/utils/errors';

/**
 * ROOMMATE DETAILS SCREEN (/roommates/<userId>): another student's roommate profile,
 * our compatibility score, the reasons (what fits ✓ and what clashes ✗), a side-by-side
 * comparison of habits, and a "Message" button. Uses the current search's criteria (SearchContext),
 * so the score matches the results card. Needs an account (others' profiles are never public).
 */
export default function RoommateDetailScreen() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="users" reason={t('gate.reason.seeRoommates')}>
      <RoommateDetail />
    </RequireAuth>
  );
}

function RoommateDetail() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  // The same criteria as the results list, so the score here is the one on the card.
  const { roommate } = useSearch();
  const { situation: _onlyForTheList, ...criteria } = roommateParams(roommate);
  const match = useGetRoommate(userId, criteria, { query: { queryKey: getGetRoommateQueryKey(userId, criteria), retry: false } });
  const mine = useGetMyRoommateProfile({ query: { queryKey: getGetMyRoommateProfileQueryKey(), retry: false } });
  const chat = useOpenChat();
  const [reporting, setReporting] = useState(false);

  if (!match.data) {
    return (
      <View style={styles.centered}>
        <Stack.Screen options={{ title: '' }} />
        {match.isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Text style={[styles.body, { color: colors.foreground }]}>{getErrorMessage(match.error, t('common.somethingWentWrong'))}</Text>
        )}
      </View>
    );
  }

  const { user, profile, score, highlights, conflicts, sharedInterests } = match.data;
  const tint = scoreColor(score, colors);

  return (
    <>
      <Stack.Screen options={{ title: user.fullName }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]}>
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.avatar, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.avatarText, { color: colors.primary }]}>{initials(user.fullName)}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={[styles.name, { color: colors.cardForeground }]}>{user.fullName}</Text>
            <Text style={[styles.muted, { color: colors.mutedForeground }]}>
              {[user.universityName, t(`roommates.situation.${profile.situation}`)].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <View style={[styles.score, { borderColor: tint }]}>
            <Text style={[styles.scoreValue, { color: tint }]}>{score}%</Text>
          </View>
        </View>

        <View style={styles.facts}>
          <Fact icon="dollar-sign" text={t('roommates.budget', { min: profile.budgetMin.toLocaleString('en-US'), max: profile.budgetMax.toLocaleString('en-US') })} />
          <Fact icon="calendar" text={t('roommates.moveIn', { date: profile.moveInDate })} />
          <Fact icon="users" text={t('roommates.wants', { count: profile.roommatesWanted })} />
        </View>

        {highlights.length ? (
          <Section title={t('roommates.detail.why')}>
            {highlights.map((reason) => (
              <Line key={reason} icon="check-circle" color={colors.primary}
                text={reason === 'interests' && sharedInterests.length ? `${t('roommates.highlight.interests')}: ${sharedInterests.join(', ')}` : t(`roommates.highlight.${reason}`)} />
            ))}
          </Section>
        ) : null}
        {conflicts.length ? (
          <Section title={t('roommates.detail.watchOut')}>
            {conflicts.map((reason) => (
              <Line key={reason} icon="alert-circle" color={colors.destructive} text={t(`roommates.conflict.${reason}`)} />
            ))}
          </Section>
        ) : null}

        <Section title={t('roommates.detail.lifestyle')}>
          <Comparison me={mine.data} them={profile} />
        </Section>

        <Section title={t('roommates.detail.about')}>
          <Text style={[styles.body, { color: colors.cardForeground }]}>{profile.bio}</Text>
          {profile.interests.length ? (
            <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('roommates.detail.interests')}: {profile.interests.join(', ')}</Text>
          ) : null}
          <Text style={[styles.muted, { color: colors.mutedForeground }]}>
            {t('roommates.detail.areas')}:{' '}
            {profile.preferredNeighborhoods.length ? profile.preferredNeighborhoods.map((n) => n.nameEn).join(', ') : t('roommates.detail.anyArea')}
          </Text>
        </Section>

        {profile.linkedListingId ? (
          <Pressable
            testID="roommate-linked-listing"
            accessibilityRole="button"
            onPress={() => router.push(`/listings/${profile.linkedListingId}`)}
            style={[styles.linkRow, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Feather name="home" size={17} color={colors.primary} />
            <Text style={[styles.linkText, { color: colors.cardForeground }]}>{t('roommates.detail.theirPlace')}</Text>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </Pressable>
        ) : null}

        <PrimaryButton
          testID="roommate-message"
          title={t('roommates.detail.message')}
          icon="message-circle"
          loading={chat.isOpening}
          onPress={() => void chat.open(user.id)}
        />
        {chat.error ? <Text style={[styles.muted, { color: colors.destructive }]}>{getErrorMessage(chat.error, '')}</Text> : null}
        <Pressable testID="roommate-report" accessibilityRole="button" onPress={() => setReporting(true)} style={styles.reportButton}>
          <Feather name="flag" size={14} color={colors.mutedForeground} />
          <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('roommates.detail.report')}</Text>
        </Pressable>
      </ScrollView>
      <ReportSheet target={reporting ? { type: 'user', id: user.id } : null} onClose={() => setReporting(false)} />
    </>
  );
}

// Table "You vs Them" for each habit (sleep, cleanliness, smoking...).
function Comparison({ me, them }: { me?: RoommateProfile; them: RoommateProfile }) {
  const { t } = useTranslation();
  const colors = useColors();
  const rows: [string, (p: RoommateProfile) => string][] = [
    ['sleep', (p) => t(`roommates.sleep.${p.sleepSchedule}`)],
    ['cleanliness', (p) => t('roommates.cleanliness', { value: p.cleanliness })],
    ['smoking', (p) => t(`roommates.smoking.${p.smoking}`)],
    ['guests', (p) => t(`roommates.guests.${p.guests}`)],
    ['studyNoise', (p) => t(`roommates.studyNoise.${p.studyNoise}`)],
    ['cooking', (p) => t(`roommates.cooking.${p.cooking}`)],
    ['pets', (p) => t(`roommates.pets.${p.pets}`)],
  ];
  return (
    <View style={[styles.table, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <View style={[styles.tableRow, styles.tableHead, { borderBottomColor: colors.border }]}>
        <Text style={[styles.cell, styles.headCell, { color: colors.mutedForeground }]}>{t('roommates.detail.them')}</Text>
        {me ? <Text style={[styles.cell, styles.headCell, { color: colors.mutedForeground }]}>{t('roommates.detail.you')}</Text> : null}
      </View>
      {rows.map(([key, describe]) => {
        const theirs = describe(them);
        const yours = me ? describe(me) : null;
        return (
          <View key={key} style={[styles.tableRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.cell, { color: colors.cardForeground }]}>{theirs}</Text>
            {yours != null ? (
              <Text style={[styles.cell, { color: yours === theirs ? colors.primary : colors.mutedForeground }]}>{yours}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

// Small layout pieces: titled section, a reason line (✓/✗), one fact with an icon.
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {children}
    </View>
  );
}

function Line({ icon, color, text }: { icon: React.ComponentProps<typeof Feather>['name']; color: string; text: string }) {
  const colors = useColors();
  return (
    <View style={styles.line}>
      <Feather name={icon} size={15} color={color} />
      <Text style={[styles.lineText, { color: colors.cardForeground }]}>{text}</Text>
    </View>
  );
}

function Fact({ icon, text }: { icon: React.ComponentProps<typeof Feather>['name']; text: string }) {
  const colors = useColors();
  return (
    <View style={[styles.fact, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Feather name={icon} size={13} color={colors.primary} />
      <Text style={[styles.factText, { color: colors.cardForeground }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 20, gap: 20 },
  flex: { flex: 1 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 13, borderWidth: 1, borderRadius: 18, padding: 15 },
  avatar: { width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: 'Inter_700Bold', fontSize: 18 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 18 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 },
  score: { borderWidth: 3, borderRadius: 30, width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
  scoreValue: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  factText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  section: { gap: 9 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  lineText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 22 },
  table: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10 },
  tableHead: { paddingVertical: 8 },
  cell: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12 },
  headCell: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.5 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 14 },
  linkText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  reportButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8 },
});
