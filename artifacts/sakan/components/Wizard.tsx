/**
 * THE GUIDED QUESTIONS LAYOUT used by Find Apartment and Find Roommate:
 *
 *   ←  Step 2 of 5                     ✕
 *   ━━━━━━━━━━━━━━━━━━━━━━━━━━━──────────      (progress bar)
 *   Where would you like to live?             (one question per step)
 *   hint text
 *   [ option cards ... ]
 *   Skip                         [ Continue ]  (one clear action)
 *
 * `embedded` = shown inside a tab (under the app header, above the tab bar) instead of full screen.
 * ← and ✕ only appear when there is somewhere to go (onBack / onClose). On Android, the hardware Back
 * button does the same as ← while this screen is in front.
 * OptionCard = one big tappable answer (icon, title, short description).
 */
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChipSelect } from '@/components/ChipSelect';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';

type Icon = React.ComponentProps<typeof Feather>['name'];

type WizardProps = {
  step: number; // 1-based
  total: number;
  title: string;
  hint?: string;
  onBack?: () => void;
  onClose?: () => void;
  primaryLabel: string;
  primaryIcon?: Icon;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  /** Optional questions can be skipped. */
  onSkip?: () => void;
  embedded?: boolean;
  children: React.ReactNode;
};

export function WizardLayout({
  step, total, title, hint, onBack, onClose, primaryLabel, primaryIcon = 'arrow-right', onPrimary, primaryDisabled, onSkip,
  embedded = false, children,
}: WizardProps) {
  const { t } = useTranslation();
  const colors = useColors();

  // Android Back = the ← button (previous question) while the wizard is the visible screen.
  // (Only Android has a hardware Back button; React Native Web doesn't support BackHandler.)
  useFocusEffect(
    useCallback(() => {
      if (!onBack || Platform.OS !== 'android') return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => subscription.remove();
    }, [onBack]),
  );

  const Container = embedded ? View : SafeAreaView;
  return (
    <Container style={[styles.screen, { backgroundColor: colors.background }]} {...(embedded ? {} : { edges: ['top', 'left', 'right', 'bottom'] as const })}>
      <View style={styles.top}>
        {onBack ? (
          <Pressable testID="wizard-back" accessibilityRole="button" accessibilityLabel={t('find.back')} onPress={onBack} hitSlop={10}
            style={[styles.iconButton, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="chevron-left" size={20} color={colors.foreground} />
          </Pressable>
        ) : (
          <View style={styles.iconSpacer} />
        )}
        <Text testID="wizard-progress" style={[styles.stepText, { color: colors.mutedForeground }]}>
          {t('find.stepOf', { step, total })}
        </Text>
        {onClose ? (
          <Pressable testID="wizard-close" accessibilityRole="button" accessibilityLabel={t('find.close')} onPress={onClose} hitSlop={10}
            style={[styles.iconButton, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="x" size={18} color={colors.foreground} />
          </Pressable>
        ) : (
          <View style={styles.iconSpacer} />
        )}
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: total, now: step }}
        style={[styles.track, { backgroundColor: colors.border }]}
      >
        <View style={[styles.fill, { backgroundColor: colors.primary, width: `${(step / total) * 100}%` }]} />
      </View>

      {/* key={step}: each new question starts at the top */}
      <ScrollView key={step} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        {hint ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>{hint}</Text> : null}
        <View style={styles.body}>{children}</View>
      </ScrollView>

      <View style={[styles.footer, embedded && styles.footerEmbedded, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
        {onSkip ? (
          <Pressable testID="wizard-skip" accessibilityRole="button" onPress={onSkip} hitSlop={8} style={styles.skip}>
            <Text style={[styles.skipText, { color: colors.mutedForeground }]}>{t('find.skip')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.primary}>
          <PrimaryButton testID="wizard-next" title={primaryLabel} icon={primaryIcon} onPress={onPrimary} disabled={primaryDisabled} />
        </View>
      </View>
    </Container>
  );
}

/** One big answer card. */
export function OptionCard({
  icon, title, description, selected, onPress, testID, badge,
}: {
  icon?: Icon;
  title: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
  badge?: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: selected ? colors.secondary : colors.card,
          borderColor: selected ? colors.primary : colors.border,
          opacity: pressed ? 0.9 : 1,
        },
      ]}
    >
      {icon ? (
        <View style={[styles.cardIcon, { backgroundColor: selected ? colors.primary : colors.secondary }]}>
          <Feather name={icon} size={19} color={selected ? colors.primaryForeground : colors.primary} />
        </View>
      ) : null}
      <View style={styles.cardCopy}>
        <View style={styles.cardTitleRow}>
          <Text style={[styles.cardTitle, { color: colors.cardForeground }]}>{title}</Text>
          {badge ? (
            <View style={[styles.badge, { backgroundColor: colors.accent + '30' }]}>
              <Text style={[styles.badgeText, { color: colors.accentForeground }]}>{badge}</Text>
            </View>
          ) : null}
        </View>
        {description ? <Text style={[styles.cardDescription, { color: colors.mutedForeground }]}>{description}</Text> : null}
      </View>
      <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.input }]}>
        {selected ? <View style={[styles.radioDot, { backgroundColor: colors.primary }]} /> : null}
      </View>
    </Pressable>
  );
}

/** Chips with an "Any" / "Doesn't matter" choice first (that choice = no filter). */
export function AnyChips<T extends string | number>({ options, value, onChange, anyLabel, testID }: {
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  anyLabel: string;
  testID: string;
}) {
  return (
    <ChipSelect<T | 'any'>
      testID={testID}
      options={[{ value: 'any' as const, label: anyLabel }, ...options]}
      value={value ?? 'any'}
      onChange={(next) => onChange(next == null || next === 'any' ? undefined : (next as T))}
    />
  );
}

/** A small titled block inside a step (e.g. "Bedrooms" above its chips). */
export function WizardSection({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {hint ? <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>{hint}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12 },
  iconButton: { width: 40, height: 40, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconSpacer: { width: 40, height: 40 },
  stepText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  track: { height: 4, marginHorizontal: 18, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  content: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 25, lineHeight: 31, letterSpacing: -0.6 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, marginTop: 8 },
  body: { gap: 12, marginTop: 22 },
  // Web has no safe-area inset: keep the button clear of the phone's home indicator.
  footer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 12, paddingBottom: Platform.OS === 'web' ? 20 : 12, borderTopWidth: StyleSheet.hairlineWidth },
  // Inside a tab the tab bar sits below, so no extra room is needed for the home indicator.
  footerEmbedded: { paddingBottom: 12 },
  skip: { paddingHorizontal: 6, paddingVertical: 12 },
  skipText: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  primary: { flex: 1 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 13, borderWidth: 1.5, borderRadius: 18, padding: 15, minHeight: 68 },
  cardIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  cardCopy: { flex: 1, gap: 3 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  cardTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  cardDescription: { fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 18 },
  badge: { borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3 },
  badgeText: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  section: { gap: 10, marginTop: 6 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  sectionHint: { fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 18, marginTop: -4 },
});
