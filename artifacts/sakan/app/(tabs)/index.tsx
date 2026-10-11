import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RecommendedListings } from '@/components/RecommendedListings';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

/**
 * HOME TAB: "Welcome, <first name>", shortcuts to the main features, and the
 * "Recommended for you" listings (components/RecommendedListings.tsx).
 */
export default function HomeScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const firstName = user?.fullName.split(/\s+/)[0] ?? 'there';

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>
              {t('home.eyebrow')}
            </Text>
            <Text style={[styles.greeting, { color: colors.foreground }]}>
              {t('home.welcome', { name: firstName })}
            </Text>
          </View>
          <Pressable
            testID="home-profile"
            accessibilityRole="button"
            accessibilityLabel={t('tabs.profile')}
            onPress={() => router.push('/(tabs)/profile')}
            style={[styles.profileButton, { backgroundColor: colors.card }]}
          >
            <Feather name="user" size={20} color={colors.primary} />
          </Pressable>
        </View>

        <View style={[styles.hero, { backgroundColor: colors.primary, borderRadius: colors.radius + 10 }]}>
          <View style={[styles.heroOrb, { backgroundColor: colors.accent }]} />
          <View style={styles.heroContent}>
            <View style={[styles.phasePill, { backgroundColor: colors.primaryForeground + '20' }]}>
              <View style={[styles.statusDot, { backgroundColor: colors.accent }]} />
              <Text style={[styles.phaseText, { color: colors.primaryForeground }]}>
                {t('home.phaseLabel')}
              </Text>
            </View>
            <Text style={[styles.heroTitle, { color: colors.primaryForeground }]}>
              {t('home.title')}
            </Text>
            <Text style={[styles.heroBody, { color: colors.primaryForeground }]}>
              {t('home.subtitle')}
            </Text>
            <View style={[styles.locationPill, { backgroundColor: colors.primaryForeground + '18' }]}>
              <Feather name="map-pin" size={13} color={colors.accent} />
              <Text style={[styles.locationText, { color: colors.primaryForeground }]}>
                Sulaimani, Kurdistan
              </Text>
            </View>
          </View>
          <Feather
            name="home"
            size={88}
            color={colors.primaryForeground}
            style={styles.heroHomeIcon}
          />
        </View>

        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 4 }]}>
            <View style={[styles.statIcon, { backgroundColor: colors.secondary }]}>
              <Feather name="check-circle" size={16} color={colors.primary} />
            </View>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{t('home.phaseLabel')}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{t('home.accountReady')}</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 4 }]}>
            <View style={[styles.statIcon, { backgroundColor: colors.accent + '30' }]}>
              <Feather name="grid" size={16} color={colors.accentForeground} />
            </View>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{t('home.spaces')}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{t('home.spacesDescription')}</Text>
          </View>
        </View>

        <RecommendedListings />

        <View style={styles.sectionHeader}>
          <View>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t('home.explore')}</Text>
            <Text style={[styles.sectionSubtitle, { color: colors.mutedForeground }]}>
              {t('home.comingNext')}
            </Text>
          </View>
          <Feather name="arrow-down-right" size={19} color={colors.mutedForeground} />
        </View>

        <View style={styles.links}>
          <Pressable
            testID="home-open-listings"
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/listings')}
            style={({ pressed }) => [
              styles.linkCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 5, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            <View style={[styles.linkIcon, { backgroundColor: colors.secondary }]}>
              <Feather name="home" size={19} color={colors.primary} />
            </View>
            <View style={styles.linkCopy}>
              <Text style={[styles.linkTitle, { color: colors.cardForeground }]}>{t('home.listingsTitle')}</Text>
              <Text style={[styles.linkSubtitle, { color: colors.mutedForeground }]}>{t('home.listingsDescription')}</Text>
            </View>
            <Feather name="chevron-right" size={19} color={colors.mutedForeground} />
          </Pressable>
          <Pressable
            testID="home-open-assistant"
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/assistant')}
            style={({ pressed }) => [
              styles.linkCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 5, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            <View style={[styles.linkIcon, { backgroundColor: colors.accent + '30' }]}>
              <Feather name="zap" size={19} color={colors.accentForeground} />
            </View>
            <View style={styles.linkCopy}>
              <Text style={[styles.linkTitle, { color: colors.cardForeground }]}>{t('home.assistantTitle')}</Text>
              <Text style={[styles.linkSubtitle, { color: colors.mutedForeground }]}>{t('home.assistantDescription')}</Text>
            </View>
            <Feather name="chevron-right" size={19} color={colors.mutedForeground} />
          </Pressable>
          <Pressable
            testID="home-post-listing"
            accessibilityRole="button"
            onPress={() => router.push('/listings/new')}
            style={({ pressed }) => [
              styles.linkCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 5, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            <View style={[styles.linkIcon, { backgroundColor: colors.secondary }]}>
              <Feather name="plus-square" size={19} color={colors.primary} />
            </View>
            <View style={styles.linkCopy}>
              <Text style={[styles.linkTitle, { color: colors.cardForeground }]}>{t('home.postTitle')}</Text>
              <Text style={[styles.linkSubtitle, { color: colors.mutedForeground }]}>{t('home.postDescription')}</Text>
            </View>
            <Feather name="chevron-right" size={19} color={colors.mutedForeground} />
          </Pressable>
          <Pressable
            testID="home-open-roommates"
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/roommates')}
            style={({ pressed }) => [
              styles.linkCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 5, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            <View style={[styles.linkIcon, { backgroundColor: colors.accent + '30' }]}>
              <Feather name="users" size={19} color={colors.accentForeground} />
            </View>
            <View style={styles.linkCopy}>
              <Text style={[styles.linkTitle, { color: colors.cardForeground }]}>{t('home.roommatesTitle')}</Text>
              <Text style={[styles.linkSubtitle, { color: colors.mutedForeground }]}>{t('home.roommatesDescription')}</Text>
            </View>
            <Feather name="chevron-right" size={19} color={colors.mutedForeground} />
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 24, gap: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 9, letterSpacing: 1.15 },
  greeting: { fontFamily: 'Inter_700Bold', fontSize: 21, letterSpacing: -0.4, marginTop: 5 },
  profileButton: { width: 43, height: 43, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  hero: { minHeight: 238, overflow: 'hidden', padding: 20, justifyContent: 'center' },
  heroOrb: { position: 'absolute', width: 190, height: 190, top: -88, right: -70, borderRadius: 120, opacity: 0.93 },
  heroContent: { maxWidth: 268, gap: 11, zIndex: 1 },
  phasePill: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 30 },
  statusDot: { width: 6, height: 6, borderRadius: 5 },
  phaseText: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.9 },
  heroTitle: { fontFamily: 'Inter_700Bold', fontSize: 27, lineHeight: 33, letterSpacing: -0.6 },
  heroBody: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, opacity: 0.86 },
  locationPill: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7, marginTop: 2 },
  locationText: { fontFamily: 'Inter_500Medium', fontSize: 10 },
  heroHomeIcon: { position: 'absolute', right: 17, bottom: 17, opacity: 0.13 },
  statsRow: { flexDirection: 'row', gap: 11 },
  statCard: { flex: 1, minHeight: 118, borderWidth: 1, padding: 13, gap: 5 },
  statIcon: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  statValue: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  statLabel: { fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 14 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  sectionSubtitle: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 4 },
  links: { gap: 10 },
  linkCard: { minHeight: 72, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 13 },
  linkIcon: { width: 41, height: 41, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  linkCopy: { flex: 1, gap: 4 },
  linkTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  linkSubtitle: { fontFamily: 'Inter_400Regular', fontSize: 11 },
});
