import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';
import { invalidateRentalQueries } from '@/utils/rentals';

/** Small building blocks shared by the rental screens (cards, buttons, info rows, bottom sheet). */

export function Card({ children, onPress, testID }: { children: React.ReactNode; onPress?: () => void; testID?: string }) {
  const colors = useColors();
  return (
    <Pressable testID={testID} disabled={!onPress} onPress={onPress} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {children}
    </Pressable>
  );
}

export function Action({ label, onPress, tone = 'primary', disabled, testID }: { label: string; onPress: () => void; tone?: 'primary' | 'danger' | 'plain'; disabled?: boolean; testID?: string }) {
  const colors = useColors();
  const bg = tone === 'primary' ? colors.primary : 'transparent';
  const fg = tone === 'primary' ? colors.primaryForeground : tone === 'danger' ? colors.destructive : colors.primary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, { backgroundColor: bg, borderColor: tone === 'primary' ? colors.primary : fg, opacity: disabled ? 0.5 : 1 }]}
    >
      <Text style={[styles.actionText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Info({ icon, text, strong }: { icon: React.ComponentProps<typeof Feather>['name']; text: string; strong?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.info}>
      <Feather name={icon} size={14} color={colors.mutedForeground} />
      <Text style={[styles.infoText, { color: colors.cardForeground, fontFamily: strong ? 'Inter_700Bold' : 'Inter_500Medium' }]}>{text}</Text>
    </View>
  );
}

export function Label({ text }: { text: string }) {
  const colors = useColors();
  return <Text style={[styles.label, { color: colors.mutedForeground }]}>{text}</Text>;
}

export function ErrorText({ text }: { text: string }) {
  const colors = useColors();
  return <Text style={[styles.error, { color: colors.destructive }]}>{text}</Text>;
}

export function Hint({ text }: { text: string }) {
  const colors = useColors();
  return <Text style={[styles.hint, { color: colors.mutedForeground }]}>{text}</Text>;
}

export function SectionTitle({ text, right }: { text: string; right?: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.sectionRow}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.foreground }]}>{text}</Text>
      {right}
    </View>
  );
}

export function SwitchRow({ label, value, onChange, testID }: { label: string; value: boolean; onChange: (v: boolean) => void; testID?: string }) {
  const colors = useColors();
  return (
    <View style={styles.switchRow}>
      <Text style={[styles.switchLabel, { color: colors.cardForeground }]}>{label}</Text>
      <Switch testID={testID} value={value} onValueChange={onChange} trackColor={{ true: colors.primary }} />
    </View>
  );
}

/** A bottom sheet with a title and scrollable content. */
export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessibilityLabel={t('common.close')} style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 16 }]}>
          <Text style={[styles.sheetTitle, { color: colors.foreground }]}>{title}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Runs a request, refreshes everything rental-related, and shows the server's message if it fails. */
export function useRun() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  return async (action: () => Promise<unknown>): Promise<boolean> => {
    try {
      await action();
      await invalidateRentalQueries(queryClient);
      return true;
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
      return false;
    }
  };
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  action: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoText: { flex: 1, fontSize: 13 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  hint: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabel: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 14 },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0008' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 14 },
  sheetTitle: { fontFamily: 'Inter_700Bold', fontSize: 18 },
});
