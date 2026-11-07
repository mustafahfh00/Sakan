import { zodResolver } from '@hookform/resolvers/zod';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { profileUpdateSchema, type ProfileUpdateInput } from '@workspace/api-zod';
import { openAuth } from '@/components/AuthGate';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { confirmAction } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';

/**
 * PROFILE TAB: my details (can be edited), and links to: My listings, Roommate profile,
 * Blocked users, Feedback, and the Admin panel (only for admins). Also the Sign out button.
 * Guests see what an account adds, with Create account / Log in.
 * Search preferences do NOT live here: each search has its own criteria (contexts/SearchContext.tsx).
 */
export default function ProfileTab() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    token,
    user,
    isLoadingProfile,
    profileError,
    updateProfile,
    signOut,
    refetchProfile,
  } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // The edit form, checked with the same rules as the server (lib/api-zod/src/auth.ts).
  const form = useForm<ProfileUpdateInput>({
    resolver: zodResolver(profileUpdateSchema),
  });

  // Fill the form with my current details.
  useEffect(() => {
    if (!user) return;
    form.reset({
      fullName: user.fullName,
      phone: user.phone,
      bio: user.bio,
      phoneVisible: user.phoneVisible,
    });
  }, [user, form]);

  // "Ava Rahim" → "AR" (shown in the round avatar).
  const initials = useMemo(
    () =>
      user?.fullName
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('') ?? 'S',
    [user?.fullName],
  );

  // SAVE: check the form, send PATCH /api/me, or show the server's error message.
  const save = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await updateProfile(values);
      setIsEditing(false);
    } catch (error) {
      setServerError(getErrorMessage(error, t('common.somethingWentWrong')));
    }
  });

  // SIGN OUT: ask "Are you sure?", then delete the token and go to the login screen.
  const confirmSignOut = () => {
    confirmAction({
      title: t('common.signOut'),
      message: t('profile.signOutConfirm'),
      confirmLabel: t('common.signOut'),
      cancelLabel: t('common.cancel'),
      destructive: true,
      onConfirm: () => {
        // You stay in the app as a guest (browsing keeps working); nothing forces you to the login screen.
        void signOut().then(() => router.replace('/(tabs)'));
      },
    });
  };

  // Guests: what an account adds, and the way to make one. Browsing doesn't need it.
  if (!token) {
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, 18) + 94 }]}>
          <View>
            <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>SAKAN · SULAIMANI</Text>
            <Text style={[styles.heading, { color: colors.foreground }]}>{t('profile.title')}</Text>
          </View>
          <View testID="guest-profile" style={[styles.identityCard, { backgroundColor: colors.primary, borderRadius: colors.radius + 10 }]}>
            <View style={[styles.avatar, { backgroundColor: colors.accent }]}>
              <Feather name="compass" size={22} color={colors.accentForeground} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.identityName, { color: colors.primaryForeground }]}>{t('profile.guestTitle')}</Text>
              <Text style={[styles.identityEmail, { color: colors.primaryForeground }]}>{t('profile.guestBody')}</Text>
            </View>
          </View>
          <View style={[styles.detailsCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 6 }]}>
            {(['message-circle', 'users', 'plus-square', 'star'] as const).map((icon, index) => (
              <DetailRow key={icon} icon={icon} label={t(`profile.guestBenefit${index + 1}Title`)} value={t(`profile.guestBenefit${index + 1}`)} last={index === 3} />
            ))}
          </View>
          <PrimaryButton testID="profile-register" title={t('gate.createAccount')} icon="user-plus"
            onPress={() => openAuth('register', { returnTo: '/profile' })} />
          <Pressable testID="profile-login" accessibilityRole="button" onPress={() => openAuth('login', { returnTo: '/profile' })}
            style={[styles.cancelButton, { borderColor: colors.border }]}>
            <Text style={[styles.cancelText, { color: colors.primary }]}>{t('gate.haveAccount')}</Text>
          </Pressable>
          <Text style={[styles.footerNote, { color: colors.mutedForeground }]}>{t('gate.free')}</Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (isLoadingProfile || !user) {
    if (profileError) {
      return (
        <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
          <View style={styles.loadingState}>
            <Feather name="user-x" size={25} color={colors.mutedForeground} />
            <Text style={[styles.errorText, { color: colors.mutedForeground }]}>
              {t('profile.loadError')}
            </Text>
            <Pressable
              testID="retry-profile"
              accessibilityRole="button"
              onPress={() => void refetchProfile()}
            >
              <Text style={[styles.link, { color: colors.primary }]}>{t('common.retry')}</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
        <View style={styles.loadingState}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[styles.errorText, { color: colors.mutedForeground }]}>{t('common.loading')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 18) + 94 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>SAKAN · SULAIMANI</Text>
            <Text style={[styles.heading, { color: colors.foreground }]}>{t('profile.title')}</Text>
          </View>
          <Pressable
            testID="sign-out"
            accessibilityRole="button"
            accessibilityLabel={t('common.signOut')}
            onPress={confirmSignOut}
            style={[styles.signOutButton, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Feather name="log-out" size={18} color={colors.cardForeground} />
          </Pressable>
        </View>

        <View style={[styles.identityCard, { backgroundColor: colors.primary, borderRadius: colors.radius + 10 }]}>
          <View style={[styles.avatar, { backgroundColor: colors.accent }]}>
            <Text style={[styles.initials, { color: colors.accentForeground }]}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.identityName, { color: colors.primaryForeground }]}>{user.fullName}</Text>
            <Text style={[styles.identityEmail, { color: colors.primaryForeground }]}>{user.email}</Text>
            <View style={[styles.roleTag, { backgroundColor: colors.primaryForeground + '20' }]}>
              <Text style={[styles.roleText, { color: colors.primaryForeground }]}>
                {t(`roles.${user.role}`)}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.sectionHeading}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{t('profile.personalDetails')}</Text>
          {!isEditing ? (
            <Pressable
              testID="edit-profile"
              accessibilityRole="button"
              onPress={() => setIsEditing(true)}
              style={styles.editAction}
            >
              <Feather name="edit-2" size={14} color={colors.primary} />
              <Text style={[styles.editText, { color: colors.primary }]}>{t('profile.edit')}</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={[styles.detailsCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 6 }]}>
          {isEditing ? (
            <View style={styles.editForm}>
              <Controller
                control={form.control}
                name="fullName"
                render={({ field, fieldState }) => (
                  <FormField
                    testID="profile-full-name"
                    label={t('auth.fullName')}
                    icon="user"
                    value={field.value ?? ''}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    autoComplete="name"
                  />
                )}
              />
              <Controller
                control={form.control}
                name="phone"
                render={({ field, fieldState }) => (
                  <FormField
                    testID="profile-phone"
                    label={t('profile.phone')}
                    icon="phone"
                    value={field.value ?? ''}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    keyboardType="phone-pad"
                    autoComplete="tel"
                  />
                )}
              />
              <Controller
                control={form.control}
                name="bio"
                render={({ field, fieldState }) => (
                  <FormField
                    testID="profile-bio"
                    label={t('profile.about')}
                    value={field.value ?? ''}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                    placeholder={t('profile.bioPlaceholder')}
                    multiline
                    inputStyle={styles.bioInput}
                    textAlignVertical="top"
                  />
                )}
              />
              <Controller
                control={form.control}
                name="phoneVisible"
                render={({ field }) => (
                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.detailLabel, { color: colors.cardForeground }]}>
                        {t('profile.phoneVisible')}
                      </Text>
                      <Text style={[styles.detailValue, { color: colors.mutedForeground }]}>
                        {t('profile.phoneVisibleHint')}
                      </Text>
                    </View>
                    <Switch
                      testID="profile-phone-visible"
                      value={field.value ?? false}
                      onValueChange={field.onChange}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor={colors.primaryForeground}
                    />
                  </View>
                )}
              />
              {serverError ? (
                <Text accessibilityRole="alert" style={[styles.errorText, { color: colors.destructive }]}>
                  {serverError}
                </Text>
              ) : null}
              <View style={styles.formButtons}>
                <Pressable
                  testID="cancel-profile-edit"
                  accessibilityRole="button"
                  onPress={() => {
                    form.reset({
                      fullName: user.fullName,
                      phone: user.phone,
                      bio: user.bio,
                      phoneVisible: user.phoneVisible,
                    });
                    setServerError(null);
                    setIsEditing(false);
                  }}
                  style={[styles.cancelButton, { borderColor: colors.border }]}
                >
                  <Text style={[styles.cancelText, { color: colors.cardForeground }]}>{t('common.cancel')}</Text>
                </Pressable>
                <View style={styles.saveButton}>
                  <PrimaryButton
                    testID="save-profile"
                    title={form.formState.isSubmitting ? t('common.saving') : t('common.save')}
                    icon="check"
                    loading={form.formState.isSubmitting}
                    onPress={() => void save()}
                  />
                </View>
              </View>
            </View>
          ) : (
            <View>
              <DetailRow icon="mail" label={t('profile.email')} value={user.email} />
              <DetailRow icon="phone" label={t('profile.phone')} value={user.phone} />
              <DetailRow
                icon="book-open"
                label={t('profile.university')}
                value={user.universityName ?? t('profile.noUniversity')}
              />
              {user.bio ? (
                <DetailRow icon="align-left" label={t('profile.about')} value={user.bio} last />
              ) : null}
            </View>
          )}
        </View>

        {user.role === 'admin' ? (
          <NavRow testID="open-admin" icon="shield" title={t('profile.admin')} hint={t('profile.adminHint')} onPress={() => router.push('/admin')} />
        ) : null}
        <NavRow testID="open-my-listings" icon="home" title={t('profile.myListings')} hint={t('profile.myListingsHint')} onPress={() => router.push('/my-listings')} />
        {user.role === 'student' ? (
          <NavRow testID="open-roommate-profile" icon="users" title={t('profile.roommateProfile')} hint={t('profile.roommateProfileHint')}
            onPress={() => router.push('/roommates/profile')} />
        ) : null}
        <NavRow testID="open-feedback" icon="message-square" title={t('profile.feedback')} hint={t('profile.feedbackHint')} onPress={() => router.push('/feedback')} />
        <NavRow testID="open-blocked" icon="slash" title={t('profile.blocked')} onPress={() => router.push('/blocked')} />

        <View style={[styles.languageRow, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 6 }]}>
          <View style={[styles.languageIcon, { backgroundColor: colors.secondary }]}>
            <Feather name="globe" size={18} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.detailLabel, { color: colors.cardForeground }]}>{t('profile.language')}</Text>
            <Text style={[styles.detailValue, { color: colors.mutedForeground }]}>{t('profile.english')}</Text>
          </View>
        </View>

        <Text style={[styles.footerNote, { color: colors.mutedForeground }]}>
          {t('profile.subtitle')}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

// One tappable row with an icon and an arrow (e.g. "My listings  >").
function NavRow({
  icon,
  title,
  hint,
  onPress,
  testID,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  title: string;
  hint?: string;
  onPress: () => void;
  testID: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.languageRow,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 6, opacity: pressed ? 0.88 : 1 },
      ]}
    >
      <View style={[styles.languageIcon, { backgroundColor: colors.secondary }]}>
        <Feather name={icon} size={18} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.detailLabel, { color: colors.cardForeground }]}>{title}</Text>
        {hint ? <Text style={[styles.detailValue, { color: colors.mutedForeground }]}>{hint}</Text> : null}
      </View>
      <Feather name="chevron-right" size={19} color={colors.mutedForeground} />
    </Pressable>
  );
}

// One read-only line of my details (icon + label + value).
function DetailRow({
  icon,
  label,
  value,
  last = false,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  label: string;
  value: string;
  last?: boolean;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.detailRow,
        !last && { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
      ]}
    >
      <View style={[styles.detailIcon, { backgroundColor: colors.secondary }]}>
        <Feather name={icon} size={16} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>{label}</Text>
        <Text style={[styles.detailValue, { color: colors.cardForeground }]}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollContent: { paddingHorizontal: 20, paddingTop: 15, gap: 19 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.2 },
  heading: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: -0.7, marginTop: 6 },
  signOutButton: { width: 42, height: 42, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  identityCard: { flexDirection: 'row', gap: 15, alignItems: 'center', padding: 19, overflow: 'hidden' },
  avatar: { width: 56, height: 56, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  initials: { fontFamily: 'Inter_700Bold', fontSize: 19 },
  identityName: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  identityEmail: { fontFamily: 'Inter_400Regular', fontSize: 12, opacity: 0.8, marginTop: 4 },
  roleTag: { alignSelf: 'flex-start', borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, marginTop: 9 },
  roleText: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  editAction: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 4 },
  editText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  detailsCard: { borderWidth: 1, overflow: 'hidden' },
  detailRow: { minHeight: 75, paddingHorizontal: 14, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailIcon: { width: 37, height: 37, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  detailLabel: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  detailValue: { fontFamily: 'Inter_600SemiBold', fontSize: 13, lineHeight: 19, marginTop: 4 },
  editForm: { gap: 17, padding: 15 },
  bioInput: { minHeight: 92, paddingTop: 11 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  formButtons: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cancelButton: { minHeight: 53, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  saveButton: { flex: 1 },
  languageRow: { minHeight: 75, paddingHorizontal: 14, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1 },
  languageIcon: { width: 39, height: 39, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  footerNote: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 19, textAlign: 'center', marginBottom: 12 },
  loadingState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  errorText: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  link: { fontFamily: 'Inter_700Bold', fontSize: 14 },
});
