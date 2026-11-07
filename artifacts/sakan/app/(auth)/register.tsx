import { zodResolver } from '@hookform/resolvers/zod';
import { Feather } from '@expo/vector-icons';
import { NotNowLink, ReasonBanner, useAuthReturn } from '@/components/AuthReturn';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { BrandHeader } from '@/components/BrandHeader';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { registerSchema, type RegisterInput } from '@workspace/api-zod';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';
import {
  getGetUniversitiesQueryKey,
  useGetUniversities,
} from '@workspace/api-client-react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * REGISTER SCREEN: create an account.
 * Fields: name, email, Iraqi phone, password, account type (student / owner), gender,
 * and university (students only — loaded from GET /api/universities).
 * Success → logged in straight away and taken back to what you were doing (?returnTo=...), or Home.
 */

// A selectable pill button (used for Student/Owner and Female/Male).
type ChoiceProps = {
  title: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
};

function ChoicePill({ title, selected, onPress, testID }: ChoiceProps) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[
        styles.choice,
        {
          backgroundColor: selected ? colors.primary : colors.card,
          borderColor: selected ? colors.primary : colors.border,
          borderRadius: colors.radius + 5,
        },
      ]}
    >
      <Text style={[styles.choiceText, { color: selected ? colors.primaryForeground : colors.cardForeground }]}>
        {title}
      </Text>
    </Pressable>
  );
}

export default function RegisterScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { register: createAccount } = useAuth();
  const afterAuth = useAuthReturn();
  const universitiesQuery = useGetUniversities({
    query: {
      queryKey: getGetUniversitiesQueryKey(),
      retry: false,
      staleTime: 5 * 60_000,
    },
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      password: '',
      role: 'student',
      gender: 'female',
      universityId: undefined,
    },
  });
  // watch() = re-draw when this field changes (e.g. show the university list only for students).
  const role = form.watch('role');
  const selectedUniversity = form.watch('universityId');

  // "Create account" button: check the form (registerSchema), then call register() from AuthContext,
  // then go back to what the user was doing (or Home).
  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await createAccount(values);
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
        { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 26 },
      ]}
      bottomOffset={84}
      keyboardShouldPersistTaps="handled"
    >
      <View className="w-full max-w-md self-center" style={styles.content}>
        <NotNowLink />
        <BrandHeader subtitle="STUDENT HOUSING · SULAIMANI" />
        <View style={styles.headingBlock}>
          <Text style={[styles.title, { color: colors.foreground }]}>{t('auth.joinSakan')}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {t('auth.registerSubtitle')}
          </Text>
        </View>
        <ReasonBanner reason={afterAuth.reason} />

        <View style={styles.form}>
          <Controller
            control={form.control}
            name="fullName"
            render={({ field, fieldState }) => (
              <FormField
                testID="register-full-name"
                label={t('auth.fullName')}
                icon="user"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                placeholder="e.g. Lana Ahmed"
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
              />
            )}
          />
          <Controller
            control={form.control}
            name="email"
            render={({ field, fieldState }) => (
              <FormField
                testID="register-email"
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
              />
            )}
          />
          <Controller
            control={form.control}
            name="phone"
            render={({ field, fieldState }) => (
              <FormField
                testID="register-phone"
                label={t('auth.phone')}
                icon="phone"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                placeholder={t('auth.phonePlaceholder')}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
              />
            )}
          />
          <Controller
            control={form.control}
            name="password"
            render={({ field, fieldState }) => (
              <FormField
                testID="register-password"
                label={t('auth.password')}
                icon="lock"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
                placeholder={t('auth.passwordHint')}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
              />
            )}
          />

          <View style={styles.choiceGroup}>
            <Text style={[styles.label, { color: colors.cardForeground }]}>{t('auth.chooseRole')}</Text>
            <View style={styles.choiceRow}>
              <ChoicePill
                testID="role-student"
                title={t('auth.studentAccount')}
                selected={role === 'student'}
                onPress={() => form.setValue('role', 'student', { shouldValidate: true })}
              />
              <ChoicePill
                testID="role-owner"
                title={t('auth.ownerAccount')}
                selected={role === 'owner'}
                onPress={() => {
                  form.setValue('role', 'owner', { shouldValidate: true });
                  form.setValue('universityId', undefined, { shouldValidate: true });
                }}
              />
            </View>
          </View>

          <View style={styles.choiceGroup}>
            <Text style={[styles.label, { color: colors.cardForeground }]}>{t('auth.chooseGender')}</Text>
            <Controller
              control={form.control}
              name="gender"
              render={({ field }) => (
                <View style={styles.choiceRow}>
                  <ChoicePill
                    testID="gender-female"
                    title={t('auth.female')}
                    selected={field.value === 'female'}
                    onPress={() => field.onChange('female')}
                  />
                  <ChoicePill
                    testID="gender-male"
                    title={t('auth.male')}
                    selected={field.value === 'male'}
                    onPress={() => field.onChange('male')}
                  />
                </View>
              )}
            />
          </View>

          {role === 'student' ? (
            <View style={styles.choiceGroup}>
              <Text style={[styles.label, { color: colors.cardForeground }]}>{t('auth.chooseUniversity')}</Text>
              {universitiesQuery.isLoading ? (
                <View style={styles.universityLoading}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={[styles.helper, { color: colors.mutedForeground }]}>{t('common.loading')}</Text>
                </View>
              ) : universitiesQuery.isError ? (
                <Pressable
                  testID="retry-universities"
                  accessibilityRole="button"
                  onPress={() => void universitiesQuery.refetch()}
                  style={[styles.retry, { borderColor: colors.border, backgroundColor: colors.card }]}
                >
                  <Text style={[styles.retryText, { color: colors.primary }]}>{t('common.retry')}</Text>
                </Pressable>
              ) : (
                <View style={styles.universities}>
                  {universitiesQuery.data?.map((university) => (
                    <Pressable
                      key={university.id}
                      testID={`university-${university.id}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selectedUniversity === university.id }}
                      onPress={() =>
                        form.setValue('universityId', university.id, {
                          shouldValidate: true,
                          shouldDirty: true,
                        })
                      }
                      style={[
                        styles.university,
                        {
                          borderColor: selectedUniversity === university.id ? colors.primary : colors.border,
                          backgroundColor: selectedUniversity === university.id ? colors.secondary : colors.card,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.universityName, { color: colors.cardForeground }]}>
                          {university.nameEn}
                        </Text>
                        <Text style={[styles.universityShortName, { color: colors.mutedForeground }]}>
                          {university.shortName}
                        </Text>
                      </View>
                      {selectedUniversity === university.id ? (
                        <Feather name="check-circle" size={19} color={colors.primary} />
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              )}
              {form.formState.errors.universityId?.message ? (
                <Text style={[styles.validationText, { color: colors.destructive }]}>
                  {form.formState.errors.universityId.message}
                </Text>
              ) : null}
            </View>
          ) : null}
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
          testID="register-submit"
          title={form.formState.isSubmitting ? t('auth.creatingAccount') : t('auth.createAccountButton')}
          icon="arrow-right"
          loading={form.formState.isSubmitting}
          onPress={() => void submit()}
        />

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
            {t('auth.haveAccount')}
          </Text>
          <Pressable testID="open-login" accessibilityRole="button" hitSlop={8} onPress={() => afterAuth.switchTo('login')}>
            <Text style={[styles.link, { color: colors.primary }]}>{t('auth.signInLink')}</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  scrollContent: { flexGrow: 1, paddingHorizontal: 23 },
  content: { gap: 24 },
  headingBlock: { gap: 8, marginTop: 14 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 30, letterSpacing: -0.8 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22 },
  form: { gap: 18 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  choiceGroup: { gap: 9 },
  choiceRow: { flexDirection: 'row', gap: 10 },
  choice: { flex: 1, minHeight: 48, paddingHorizontal: 9, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  choiceText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, textAlign: 'center' },
  universityLoading: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54 },
  helper: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  retry: { minHeight: 48, borderWidth: 1, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  retryText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  universities: { gap: 8 },
  university: { minHeight: 55, borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 10 },
  universityName: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  universityShortName: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 2 },
  validationText: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  errorBox: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderWidth: 1, borderRadius: 14, padding: 13 },
  errorText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
  footer: { borderTopWidth: 1, paddingTop: 19, paddingBottom: 8, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  footerText: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  link: { fontFamily: 'Inter_700Bold', fontSize: 13 },
});
