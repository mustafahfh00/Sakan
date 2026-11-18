/**
 * Shared bits of the login and register screens for PROGRESSIVE REGISTRATION:
 *   useAuthReturn() → reads ?reason=...&returnTo=... and, after a successful sign-in, takes the user
 *                     back to what they were doing (the listing, the search...) instead of Home.
 *   <ReasonBanner>  → "Create an account to contact this property owner" at the top of the form.
 *   <NotNowLink>    → leave without an account and keep browsing as a guest.
 */
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { markWelcomeSeen } from '@/utils/onboarding';

export function useAuthReturn() {
  const { returnTo, reason, continueTo } = useLocalSearchParams<{ returnTo?: string; reason?: string; continueTo?: string }>();

  /** After login/register: on to `continueTo`, or back to the screen that asked for an account, or Home. */
  const finish = () => {
    markWelcomeSeen();
    if (continueTo) router.replace(continueTo as Href);
    else if (returnTo && router.canGoBack()) router.back();
    else router.replace((returnTo || '/(tabs)') as Href);
  };

  /** Switch between login and register without stacking them, keeping why/where. */
  const switchTo = (mode: 'login' | 'register') => {
    const params: Record<string, string> = {};
    if (reason) params.reason = reason;
    if (returnTo) params.returnTo = returnTo;
    if (continueTo) params.continueTo = continueTo;
    router.replace({ pathname: mode === 'login' ? '/(auth)/login' : '/(auth)/register', params });
  };

  return { reason, returnTo, finish, switchTo };
}

export function ReasonBanner({ reason }: { reason?: string }) {
  const { t } = useTranslation();
  const colors = useColors();
  if (!reason) return null;
  return (
    <View testID="auth-reason" style={[styles.banner, { backgroundColor: colors.secondary, borderColor: colors.primary + '30' }]}>
      <Feather name="info" size={16} color={colors.primary} />
      <View style={styles.flex}>
        <Text style={[styles.bannerTitle, { color: colors.foreground }]}>{reason}</Text>
        <Text style={[styles.bannerBody, { color: colors.mutedForeground }]}>{t('gate.comeBack')}</Text>
      </View>
    </View>
  );
}

export function NotNowLink() {
  const { t } = useTranslation();
  const colors = useColors();
  const leave = () => {
    markWelcomeSeen();
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };
  return (
    <Pressable testID="auth-not-now" accessibilityRole="button" onPress={leave} hitSlop={10} style={styles.notNow}>
      <Feather name="chevron-left" size={17} color={colors.mutedForeground} />
      <Text style={[styles.notNowText, { color: colors.mutedForeground }]}>{t('gate.keepBrowsing')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderWidth: 1, borderRadius: 14, padding: 13 },
  bannerTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 14, lineHeight: 20 },
  bannerBody: { fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 18, marginTop: 2 },
  notNow: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 4 },
  notNowText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});
