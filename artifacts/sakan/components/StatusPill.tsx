import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';

/** A small coloured label for a rental status: green = good, gold = waiting, red = stopped. */
const TONES: Record<string, 'good' | 'warn' | 'bad' | 'neutral'> = {
  confirmed: 'good', completed: 'good', accepted: 'good', active: 'good', paid: 'good', contracted: 'good', converted: 'good', offer_received: 'good', seen: 'warn', in_progress: 'warn', fixed: 'good',
  pending: 'warn', submitted: 'warn', under_review: 'warn', clarification_requested: 'warn', reschedule_requested: 'warn', changes_requested: 'warn', open: 'warn', pending_signature: 'warn', reported: 'warn', due: 'warn',
  declined: 'bad', cancelled: 'bad', rejected: 'bad', withdrawn: 'bad', overdue: 'bad', expired: 'bad', no_show: 'bad', superseded: 'neutral',
  ended: 'neutral',
};

export function StatusPill({ status }: { status: string }) {
  const { t } = useTranslation();
  const colors = useColors();
  const tone = TONES[status] ?? 'neutral';
  const palette = { good: '#2F7D5B', warn: colors.accent, bad: colors.destructive, neutral: colors.mutedForeground }[tone];
  return (
    <View style={[styles.pill, { borderColor: palette }]}>
      <Text style={[styles.pillText, { color: palette }]}>{t(`rental.status.${status}`)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
});
