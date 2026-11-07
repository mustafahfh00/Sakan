import { zodResolver } from '@hookform/resolvers/zod';
import { NotNowLink, ReasonBanner, useAuthReturn } from '@/components/AuthReturn';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { BrandHeader } from '@/components/BrandHeader';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { loginSchema, type LoginInput } from '@workspace/api-zod';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * LOGIN SCREEN: email + password.
 * The form is checked first in the app (loginSchema), then sent to the server.
 * Success → back to what you were doing (?returnTo=...), or Home. Failure → show the server's message
 * (e.g. "Email or password is incorrect."). Opened with ?reason=... it says why an account is needed.
 */
export default function LoginScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { login } = useAuth();
  const afterAuth = useAuthReturn();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // react-hook-form manages the inputs; zodResolver checks them with loginSchema (lib/api-zod/src/auth.ts).
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  // "Sign in" button: only runs if the form is valid. Calls login() from AuthContext,
  // then goes back to what the user was doing (or Home).
  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await login(values);
      afterAuth.finish();
    } catch (error) {
      setServerError(getErrorMessage(error, t('common.somethingWentWrong')));
    }
  });

  return (
    <KeyboardAwareScrollViewCompat
      className="flex-1 bg-sand"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 24 },
      ]}
      bottomOffset={76}
      keyboardShouldPersistTaps="handled"
    >
      <View className="w-full max-w-md self-center" style={styles.content}>
        <NotNowLink />
        <BrandHeader subtitle="STUDENT HOUSING · SULAIMANI" />
        <View style={styles.headingBlock}>
          <Text style={[styles.title, { color: colors.foreground }]}>{t('auth.welcomeBack')}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {t('auth.loginSubtitle')}
          </Text>
        </View>
        <ReasonBanner reason={afterAuth.reason} />

        <View style={styles.form}>
          <Controller
            control={form.control}
            name="email"
            render={({ field, fieldState }) => (
              <FormField
                testID="login-email"
                label={t('auth.email')}
                icon="mail"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                placeholder={t('auth.emailPlaceholder')}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
              />
            )}
          />
          <Controller
            control={form.control}
            name="password"
            render={({ field, fieldState }) => (
              <FormField
                testID="login-password"
                label={t('auth.password')}
                icon="lock"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                placeholder={t('auth.passwordPlaceholder')}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoComplete="current-password"
                textContentType="password"
                rightAccessory={
                  <Pressable
                    testID="toggle-password-visibility"
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    hitSlop={10}
                    onPress={() => setShowPassword((visible) => !visible)}
                  >
                    <Feather
                      name={showPassword ? 'eye-off' : 'eye'}
                      size={17}
                      color={colors.mutedForeground}
                    />
                  </Pressable>
                }
              />
            )}
          />
        </View>

        {serverError ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBox,
              { backgroundColor: colors.destructive + '12', borderColor: colors.destructive + '42' },
            ]}
          >
            <Feather name="alert-circle" size={16} color={colors.destructive} />
            <Text style={[styles.errorText, { color: colors.destructive }]}>{serverError}</Text>
          </View>
        ) : null}

        <PrimaryButton
          testID="login-submit"
          title={form.formState.isSubmitting ? t('auth.signingIn') : t('auth.signIn')}
          icon="arrow-right"
          loading={form.formState.isSubmitting}
          onPress={() => void submit()}
        />

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
            {t('auth.noAccount')}
          </Text>
          <Pressable testID="open-register" accessibilityRole="button" hitSlop={8} onPress={() => afterAuth.switchTo('register')}>
            <Text style={[styles.link, { color: colors.primary }]}>{t('auth.createAccount')}</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  scrollContent: { flexGrow: 1, paddingHorizontal: 23, justifyContent: 'center' },
  content: { gap: 26 },
  headingBlock: { gap: 8, marginTop: 20 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 31, letterSpacing: -0.8 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 23 },
  form: { gap: 18 },
  errorBox: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderWidth: 1, borderRadius: 14, padding: 13 },
  errorText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
  footer: { borderTopWidth: 1, paddingTop: 21, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  footerText: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  link: { fontFamily: 'Inter_700Bold', fontSize: 13 },
});
