import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openAuth, useAuthPrompt } from '@/components/AuthGate';
import { RecommendedListings } from '@/components/RecommendedListings';
import { useAuth } from '@/contexts/AuthContext';
import { useSearch } from '@/contexts/SearchContext';
import { useColors } from '@/hooks/useColors';
import { usePlaceNames } from '@/hooks/usePlaceNames';
import { housingChips, roommateChips } from '@/utils/search';

type Icon = React.ComponentProps<typeof Feather>['name'];

/**
 * HOME TAB — a clear starting point: "What are you looking for?" with three choices
 *   Find a place to live → guided housing questions (find/home)
 *   Find a roommate      → guided roommate questions (find/roommate)
 *   Explore housing      → every listing, with filters and a map (Homes tab)
 * Below: continue the last search, ask the AI assistant, post a listing, and (signed-in students)
 * "Recommended for you". Works for guests too.
 */
export default function HomeScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const { user, token } = useAuth();
  const search = useSearch();
  const places = usePlaceNames();
  const auth = useAuthPrompt();
  const firstName = user?.fullName.split(/\s+/)[0];

  const lastHousing = search.housingMode === 'guided' ? housingChips(search.housing, t, places) : [];
  const lastRoommate = search.roommateMode === 'guided' ? roommateChips(search.roommate, t, places) : [];

  const exploreAll = () => {
    search.setHousing({}, 'browse');
    router.navigate('/(tabs)/listings');
  };

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.brand}>
            <Image source={require('../../assets/images/icon_2.png')} style={styles.logo} accessibilityLabel="Sakan" />
            <View>
              <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>{t('home.eyebrow')}</Text>
              <Text style={[styles.greeting, { color: colors.foreground }]}>
                {firstName ? t('home.welcome', { name: firstName }) : t('home.welcomeGuest')}
              </Text>
            </View>
          </View>
          {token ? (
            <Pressable testID="home-profile" accessibilityRole="button" accessibilityLabel={t('tabs.profile')}
              onPress={() => router.navigate('/(tabs)/profile')} style={[styles.round, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="user" size={19} color={colors.primary} />
            </Pressable>
          ) : (
            <Pressable testID="home-login" accessibilityRole="button" onPress={() => openAuth('login', { returnTo: '/' })}
              style={[styles.loginPill, { borderColor: colors.primary }]}>
              <Text style={[styles.loginText, { color: colors.primary }]}>{t('home.login')}</Text>
            </Pressable>
          )}
        </View>

        <Text accessibilityRole="header" style={[styles.question, { color: colors.foreground }]}>{t('home.question')}</Text>

        <GoalCard testID="home-find-home" primary icon="home" title={t('home.findHome')} body={t('home.findHomeBody')}
          onPress={() => router.push('/find/home')} />
        <GoalCard testID="home-find-roommate" icon="users" title={t('home.findRoommate')} body={t('home.findRoommateBody')}
          onPress={() => router.push('/find/roommate')} />
        <GoalCard testID="home-explore" icon="map" title={t('home.explore')} body={t('home.exploreBody')} onPress={exploreAll} />

        {lastHousing.length || lastRoommate.length ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t('home.continueTitle')}</Text>
            {lastHousing.length ? (
              <ContinueRow testID="home-continue-housing" icon="home" title={t('home.continueHousing')}
                summary={lastHousing.map((c) => c.label).join(' · ')} onPress={() => router.navigate('/(tabs)/listings')} />
            ) : null}
            {lastRoommate.length ? (
              <ContinueRow testID="home-continue-roommate" icon="users" title={t('home.continueRoommate')}
                summary={lastRoommate.map((c) => c.label).join(' · ')} onPress={() => router.navigate('/(tabs)/roommates')} />
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t('home.moreTitle')}</Text>
          <SmallRow testID="home-open-assistant" icon="zap" tint="accent" title={t('home.assistantTitle')} body={t('home.assistantDescription')}
            onPress={() => router.navigate('/(tabs)/assistant')} />
          <SmallRow testID="home-post-listing" icon="plus-square" title={t('home.postTitle')} body={t('home.postDescription')}
            onPress={() => auth.require(t('gate.reason.postListing'), () => router.push('/listings/new'))} />
        </View>

        {token && user?.role === 'student' ? <RecommendedListings /> : null}
      </ScrollView>
      {auth.sheet}
    </SafeAreaView>
  );
}

// One of the three big choices.
function GoalCard({ icon, title, body, onPress, testID, primary = false }: {
  icon: Icon; title: string; body: string; onPress: () => void; testID: string; primary?: boolean;
}) {
  const colors = useColors();
  const fg = primary ? colors.primaryForeground : colors.cardForeground;
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [
        styles.goal,
        { backgroundColor: primary ? colors.primary : colors.card, borderColor: primary ? colors.primary : colors.border, opacity: pressed ? 0.92 : 1 },
      ]}>
      <View style={[styles.goalIcon, { backgroundColor: primary ? colors.accent : colors.secondary }]}>
        <Feather name={icon} size={22} color={primary ? colors.accentForeground : colors.primary} />
      </View>
      <View style={styles.flex}>
        <Text style={[styles.goalTitle, { color: fg }]}>{title}</Text>
        <Text style={[styles.goalBody, { color: fg, opacity: primary ? 0.85 : 1 }, !primary && { color: colors.mutedForeground }]}>{body}</Text>
      </View>
      <Feather name="arrow-right" size={20} color={primary ? colors.accent : colors.primary} />
    </Pressable>
  );
}

function ContinueRow({ icon, title, summary, onPress, testID }: { icon: Icon; title: string; summary: string; onPress: () => void; testID: string }) {
  const colors = useColors();
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.small, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.9 : 1 }]}>
      <Feather name="rotate-ccw" size={16} color={colors.primary} />
      <View style={styles.flex}>
        <Text style={[styles.smallTitle, { color: colors.cardForeground }]}>
          <Feather name={icon} size={12} color={colors.mutedForeground} />  {title}
        </Text>
        <Text numberOfLines={1} style={[styles.smallBody, { color: colors.mutedForeground }]}>{summary}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

function SmallRow({ icon, title, body, onPress, testID, tint = 'primary' }: {
  icon: Icon; title: string; body: string; onPress: () => void; testID: string; tint?: 'primary' | 'accent';
}) {
  const colors = useColors();
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.small, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.9 : 1 }]}>
      <View style={[styles.smallIcon, { backgroundColor: tint === 'accent' ? colors.accent + '30' : colors.secondary }]}>
        <Feather name={icon} size={17} color={tint === 'accent' ? colors.accentForeground : colors.primary} />
      </View>
      <View style={styles.flex}>
        <Text style={[styles.smallTitle, { color: colors.cardForeground }]}>{title}</Text>
        <Text style={[styles.smallBody, { color: colors.mutedForeground }]}>{body}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1 },
  logo: { width: 40, height: 40, borderRadius: 12 },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 9, letterSpacing: 1.15 },
  greeting: { fontFamily: 'Inter_700Bold', fontSize: 18, letterSpacing: -0.3, marginTop: 3 },
  round: { width: 42, height: 42, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  loginPill: { borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  loginText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  question: { fontFamily: 'Inter_700Bold', fontSize: 26, lineHeight: 32, letterSpacing: -0.7, marginTop: 6, marginBottom: 4 },
  goal: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1, borderRadius: 22, padding: 16, minHeight: 88 },
  goalIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  goalTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  goalBody: { fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 18, marginTop: 3 },
  flex: { flex: 1 },
  section: { gap: 9, marginTop: 12 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  small: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 12 },
  smallIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  smallTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 13.5 },
  smallBody: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 2 },
});
