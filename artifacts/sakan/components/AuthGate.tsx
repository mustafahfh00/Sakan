/**
 * PROGRESSIVE REGISTRATION — guests can explore Sakan freely; we only ask them to sign in when an
 * action really needs an account (messaging, posting, a roommate profile...), and we say WHY.
 *
 *   openAuth('register', { reason, returnTo }) → open the sign-up / login screen; after it succeeds
 *                                               the user comes back to where they were.
 *   <RequireAuth reason="...">                 → wraps a whole screen that needs an account.
 *   <SignInRequired reason="..." />            → the friendly panel shown instead (also used by tabs).
 *   useAuthPrompt()                            → a small sheet for a single button ("Message owner").
 *
 * This only improves the experience: the server protects every one of these actions itself.
 */
import { Feather } from '@expo/vector-icons';
import { Stack, router, usePathname } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

type Icon = React.ComponentProps<typeof Feather>['name'];

/**
 * Open the login or sign-up screen.
 *   returnTo   = go back to this screen after it succeeds (it is underneath, so we just go back).
 *   continueTo = carry on to this screen afterwards (e.g. the recommendation questions).
 */
export function openAuth(mode: 'login' | 'register', options: { reason?: string; returnTo?: string; continueTo?: string } = {}) {
  const params: Record<string, string> = {};
  if (options.reason) params.reason = options.reason;
  if (options.returnTo) params.returnTo = options.returnTo;
  if (options.continueTo) params.continueTo = options.continueTo;
  router.push({ pathname: mode === 'login' ? '/(auth)/login' : '/(auth)/register', params });
}

/** The friendly "you need an account for this" panel, with Create account / Log in buttons. */
export function SignInRequired({ reason, title, icon = 'lock', testID }: { reason: string; title?: string; icon?: Icon; testID?: string }) {
  const { t } = useTranslation();
  const colors = useColors();
  const returnTo = usePathname();

  return (
    <View testID={testID ?? 'sign-in-required'} style={styles.panel}>
      <View style={[styles.iconWrap, { backgroundColor: colors.secondary }]}>
        <Feather name={icon} size={26} color={colors.primary} />
      </View>
      <Text style={[styles.title, { color: colors.foreground }]}>{title ?? t('gate.title')}</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>{reason}</Text>
      <View style={styles.buttons}>
        <PrimaryButton testID="gate-register" title={t('gate.createAccount')} icon="user-plus" onPress={() => openAuth('register', { reason, returnTo })} />
        <Pressable testID="gate-login" accessibilityRole="button" onPress={() => openAuth('login', { reason, returnTo })} style={[styles.secondary, { borderColor: colors.border }]}>
          <Text style={[styles.secondaryText, { color: colors.primary }]}>{t('gate.haveAccount')}</Text>
        </Pressable>
      </View>
      <Text style={[styles.free, { color: colors.mutedForeground }]}>{t('gate.free')}</Text>
    </View>
  );
}

/** Show `children` to signed-in users; guests see why they need an account instead. */
export function RequireAuth({ reason, icon, title = '', children }: { reason: string; icon?: Icon; title?: string; children: React.ReactNode }) {
  const { isReady, token } = useAuth();
  const colors = useColors();
  if (!isReady) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  if (!token) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title }} />
        <SignInRequired reason={reason} icon={icon} />
      </View>
    );
  }
  return <>{children}</>;
}

/**
 * For a single protected button on a public screen:
 *   const auth = useAuthPrompt();
 *   onPress={() => auth.require(t('gate.reason.contactOwner'), () => chat.open(...))}
 *   ...{auth.sheet}
 * Signed in → runs the action. Guest → a sheet explains why an account is needed.
 */
export function useAuthPrompt() {
  const { token } = useAuth();
  const [reason, setReason] = useState<string | null>(null);
  const returnTo = usePathname();

  const require = useCallback(
    (why: string, action: () => void) => {
      if (token) action();
      else setReason(why);
    },
    [token],
  );

  const sheet = <AuthPromptSheet reason={reason} returnTo={returnTo} onClose={() => setReason(null)} />;
  return { require, sheet, isGuest: !token };
}

function AuthPromptSheet({ reason, returnTo, onClose }: { reason: string | null; returnTo: string; onClose: () => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  // When going on to log in / sign up, close instantly so the sheet doesn't fade over the next screen.
  const [instant, setInstant] = useState(false);
  const go = (mode: 'login' | 'register') => {
    const why = reason ?? undefined;
    setInstant(true);
    onClose();
    openAuth(mode, { reason: why, returnTo });
  };

  return (
    <Modal visible={reason != null} transparent animationType={instant ? 'none' : 'fade'} onRequestClose={onClose}
      onShow={() => setInstant(false)}>
      <Pressable accessibilityLabel={t('common.cancel')} style={styles.backdrop} onPress={onClose} />
      <View testID="auth-prompt" style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 20 }]}>
        <View style={[styles.handle, { backgroundColor: colors.border }]} />
        <View style={[styles.iconWrap, { backgroundColor: colors.secondary, alignSelf: 'center' }]}>
          <Feather name="user-plus" size={24} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>{reason}</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>{t('gate.sheetBody')}</Text>
        <PrimaryButton testID="prompt-register" title={t('gate.createAccount')} icon="user-plus" onPress={() => go('register')} />
        <Pressable testID="prompt-login" accessibilityRole="button" onPress={() => go('login')} style={[styles.secondary, { borderColor: colors.border }]}>
          <Text style={[styles.secondaryText, { color: colors.primary }]}>{t('gate.haveAccount')}</Text>
        </Pressable>
        <Pressable testID="prompt-not-now" accessibilityRole="button" onPress={onClose} style={styles.notNow}>
          <Text style={[styles.free, { color: colors.mutedForeground }]}>{t('gate.notNow')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center' },
  panel: { alignItems: 'stretch', gap: 12, paddingHorizontal: 24, paddingVertical: 28 },
  iconWrap: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  title: { fontFamily: 'Inter_700Bold', fontSize: 20, textAlign: 'center', letterSpacing: -0.3, marginTop: 4 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  buttons: { gap: 10, marginTop: 8 },
  secondary: { minHeight: 52, borderWidth: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  free: { fontFamily: 'Inter_400Regular', fontSize: 12, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: '#0006' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 22, paddingTop: 10, gap: 12 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 8 },
  notNow: { paddingVertical: 8 },
});
