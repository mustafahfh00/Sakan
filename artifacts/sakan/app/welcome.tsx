import { Feather } from '@expo/vector-icons';
import { Redirect, router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openAuth } from '@/components/AuthGate';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { markWelcomeSeen } from '@/utils/onboarding';

/**
 * WELCOME — the first thing a new visitor sees. It explains what Sakan is and the two things it
 * does, then lets them explore as a guest, log in, or create an account. Registration is never
 * required just to look around.
 */
export default function WelcomeScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const { token } = useAuth();

  if (token) return <Redirect href="/(tabs)" />;

  // Go into the app as a guest (optionally straight into one of the guided searches).
  const explore = (start?: Href) => {
    markWelcomeSeen();
    if (start) router.replace(start);
    else router.replace('/(tabs)');
  };
  const auth = (mode: 'login' | 'register') => {
    markWelcomeSeen();
    openAuth(mode);
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.brand}>
          <Image source={require('../assets/images/icon_2.png')} style={styles.logo} accessibilityLabel="Sakan" />
          <Text style={[styles.brandName, { color: colors.foreground }]}>sakan</Text>
        </View>

        <View style={styles.headline}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{t('welcome.title')}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{t('welcome.subtitle')}</Text>
        </View>

        <ServiceCard testID="welcome-housing" icon="home" title={t('welcome.housingTitle')} body={t('welcome.housingBody')}
          onPress={() => explore('/find/home')} />
        <ServiceCard testID="welcome-roommates" icon="users" title={t('welcome.roommatesTitle')} body={t('welcome.roommatesBody')}
          onPress={() => explore('/find/roommate')} />

        <View style={[styles.assistant, { backgroundColor: colors.accent + '22' }]}>
          <Feather name="zap" size={16} color={colors.accentForeground} />
          <Text style={[styles.assistantText, { color: colors.accentForeground }]}>{t('welcome.assistant')}</Text>
        </View>
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <PrimaryButton testID="welcome-explore" title={t('welcome.explore')} icon="compass" onPress={() => explore()} />
        <View style={styles.authRow}>
          <Pressable testID="welcome-register" accessibilityRole="button" onPress={() => auth('register')}
            style={[styles.outline, { borderColor: colors.primary }]}>
            <Text style={[styles.outlineText, { color: colors.primary }]}>{t('welcome.createAccount')}</Text>
          </Pressable>
          <Pressable testID="welcome-login" accessibilityRole="button" onPress={() => auth('login')}
            style={[styles.outline, { borderColor: colors.border }]}>
            <Text style={[styles.outlineText, { color: colors.foreground }]}>{t('welcome.login')}</Text>
          </Pressable>
        </View>
        <Text style={[styles.note, { color: colors.mutedForeground }]}>{t('welcome.guestNote')}</Text>
      </View>
    </SafeAreaView>
  );
}

function ServiceCard({ icon, title, body, onPress, testID }: {
  icon: React.ComponentProps<typeof Feather>['name']; title: string; body: string; onPress: () => void; testID: string;
}) {
  const colors = useColors();
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.9 : 1 }]}>
      <View style={[styles.cardIcon, { backgroundColor: colors.primary }]}>
        <Feather name={icon} size={22} color={colors.primaryForeground} />
      </View>
      <View style={styles.cardCopy}>
        <Text style={[styles.cardTitle, { color: colors.cardForeground }]}>{title}</Text>
        <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>{body}</Text>
      </View>
      <Feather name="chevron-right" size={20} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 16, gap: 14 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40, borderRadius: 12 },
  brandName: { fontFamily: 'Inter_700Bold', fontSize: 20, letterSpacing: -0.5 },
  headline: { gap: 10, marginTop: 18, marginBottom: 8 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 31, lineHeight: 37, letterSpacing: -0.9 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1, borderRadius: 20, padding: 16 },
  cardIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  cardCopy: { flex: 1, gap: 4 },
  cardTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  cardBody: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  assistant: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, padding: 12 },
  assistantText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12.5, lineHeight: 18 },
  // Web has no safe-area inset: keep the last line clear of the phone's home indicator.
  footer: { paddingHorizontal: 22, paddingTop: 14, paddingBottom: Platform.OS === 'web' ? 22 : 10, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  authRow: { flexDirection: 'row', gap: 10 },
  outline: { flex: 1, minHeight: 50, borderWidth: 1.5, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  outlineText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  note: { fontFamily: 'Inter_400Regular', fontSize: 12, textAlign: 'center' },
});
