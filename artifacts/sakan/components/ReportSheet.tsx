import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCreateReport, type ReportReason, type ReportTargetType } from '@workspace/api-client-react';
import { ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';

const REASONS: ReportReason[] = ['fake_scam', 'already_rented', 'wrong_price_info', 'inappropriate_content', 'harassment', 'other'];

type Props = {
  target: { type: ReportTargetType; id: string } | null;
  onClose: () => void;
};

/** Report a listing, a person or a message. Visible while `target` is set. */
/**
 * THE REPORT POP-UP: choose a reason (scam, already rented, wrong price, inappropriate,
 * harassment, other) + optional details → POST /api/reports. Used for listings, users and messages.
 * It is open when `target` is set, closed when it's null.
 */
export function ReportSheet({ target, onClose }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const create = useCreateReport();

  const close = () => {
    setReason(null);
    setDetails('');
    setError(null);
    onClose();
  };

  // SEND REPORT button.
  const submit = async () => {
    if (!target || !reason) return;
    setError(null);
    try {
      await create.mutateAsync({ data: { targetType: target.type, targetId: target.id, reason, details: details.trim() || null } });
      close();
      notify(t('report.sent'));
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <Modal visible={target != null} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 12 }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.cancel')} onPress={close} hitSlop={10}>
            <Feather name="x" size={22} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.title, { color: colors.foreground }]}>{t('report.title')}</Text>
          <View style={{ width: 22 }} />
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.label, { color: colors.foreground }]}>{t('report.reasonLabel')}</Text>
          <ChipSelect
            testID="report-reason"
            options={REASONS.map((value) => ({ value, label: t(`report.reason.${value}`) }))}
            value={reason}
            onChange={setReason}
          />
          <FormField
            testID="report-details"
            label={t('report.details')}
            value={details}
            onChangeText={setDetails}
            placeholder={t('report.detailsPlaceholder')}
            multiline
            maxLength={1000}
            textAlignVertical="top"
            inputStyle={{ minHeight: 90, paddingTop: 12 }}
          />
          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
        </ScrollView>
        <View style={styles.footer}>
          <PrimaryButton
            testID="report-submit"
            title={t('report.submit')}
            icon="flag"
            loading={create.isPending}
            disabled={!reason}
            onPress={() => void submit()}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  content: { padding: 20, gap: 16 },
  label: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  footer: { paddingHorizontal: 20, paddingTop: 8 },
});
