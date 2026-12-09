import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Feather } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getGetContractPaymentsQueryKey,
  getGetContractQueryKey,
  getGetMoveInChecklistQueryKey,
  useCancelContract,
  useConfirmPayment,
  useCreatePayment,
  useGetMoveInChecklist,
  useReviseContract,
  useToggleMoveInItem,
  useCreateMaintenanceRequest,
  useCreateReview,
  useEndContract,
  useGetContract,
  useGetContractPayments,
  useReportPayment,
  useSignContract,
  type Contract,
  type Payment,
  type PaymentReportMethod,
} from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { Action, Card, Hint, useRun } from '@/components/RentalUI';
import { router } from 'expo-router';
import { addDays, dateTimeLabel, todayKey } from '@/utils/baghdad';
import { downloadProtectedFile } from '@/utils/downloadFile';
import { ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { confirmAction, notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';
import { formatRent } from '@/utils/listings';
import { pickAndUploadImage } from '@/utils/uploadImage';
import { formatDate, formatDateTime, invalidateRentalQueries } from '@/utils/rentals';
import { StatusPill } from '@/components/StatusPill';
import { AuthImage } from '@/components/AuthImage';

/**
 * ONE CONTRACT (/contracts/<id>): the agreement text, who has signed, the payment schedule and the review.
 *   - Both sides read the text, type their full name and tap "Sign". When both signed, the lease is active,
 *     the home is marked rented and the deposit + monthly rent schedule appears.
 *   - Tenant taps "I paid" (cash / bank / wallet) → owner taps "Confirm received" → a receipt number is issued.
 *   - After signing, each side can rate the other.
 */
function ContractScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const contract = useGetContract(id, { query: { queryKey: getGetContractQueryKey(id), refetchInterval: 10_000 } });
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: contract.data?.listing.title ?? '' }} />
      {contract.isLoading || !contract.data ? <ActivityIndicator color={colors.primary} /> : <ContractView contract={contract.data} />}
    </ScrollView>
  );
}

function ContractView({ contract }: { contract: Contract }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isOwner = user?.id === contract.owner.id;
  const [name, setName] = useState(user?.fullName ?? '');
  const sign = useSignContract();
  const cancel = useCancelContract();
  const end = useEndContract();
  const { token } = useAuth();
  const downloadPdf = async () => {
    try {
      const saved = await downloadProtectedFile(`/api/contracts/${contract.id}/pdf`, token ?? '', `${contract.referenceNo ?? 'rental-record'}.pdf`);
      if (!saved) notify(t('plat.agreement.pdfWebOnly'));
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };
  const iSigned = isOwner ? contract.ownerSignedAt : contract.studentSignedAt;
  const showPayments = contract.status === 'active' || contract.status === 'ended';

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await invalidateRentalQueries(queryClient);
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <>
      <View style={styles.rowBetween}>
        <Text style={[styles.h1, { color: colors.foreground }]}>{t('rental.contract.title')}</Text>
        <StatusPill status={contract.status} />
      </View>
      <Text testID="agreement-ref" style={[styles.hint, { color: colors.mutedForeground }]}>
        {t('plat.agreement.ref', { ref: contract.referenceNo ?? '—', version: contract.version })}
      </Text>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t(`plat.agreement.meaning.${contract.status}`)}</Text>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Fact label={t('rental.contract.owner')} value={contract.owner.fullName} />
        <Fact label={t('rental.contract.student')} value={contract.student.fullName} />
        <Fact label={t('rental.contract.rent')} value={t('rental.contract.perMonth', { amount: formatRent(contract.rentAmount, contract.currency) })} />
        <Fact label={t('rental.contract.deposit')} value={formatRent(contract.depositAmount, contract.currency)} />
        <Fact label={t('rental.contract.period')} value={`${formatDate(contract.startDate)} → ${formatDate(contract.endDate)}`} />
        <Fact label={t('plat.agreement.people')} value={String(contract.occupants)} />
      </View>
      <View style={styles.linkRow}>
        <Action testID="open-application" tone="plain" label={t('plat.agreement.viewApplication')} onPress={() => router.push(`/applications/${contract.applicationId}`)} />
        <Action testID="download-pdf" tone="plain" label={t('plat.agreement.pdf')} onPress={() => void downloadPdf()} />
      </View>

      <Text style={[styles.h2, { color: colors.foreground }]}>{t('rental.contract.terms')}</Text>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text testID="contract-terms" selectable style={[styles.terms, { color: colors.cardForeground }]}>{contract.terms}</Text>
      </View>

      <Text style={[styles.h2, { color: colors.foreground }]}>{t('plat.agreement.acks', { version: contract.version })}</Text>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Signature label={t('rental.contract.owner')} name={contract.ownerSignature} at={contract.ownerSignedAt} />
        <Signature label={t('rental.contract.student')} name={contract.studentSignature} at={contract.studentSignedAt} />
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('plat.agreement.notLegal')}</Text>
      </View>
      {contract.acknowledgments.length > contract.acknowledgments.filter((a) => a.version === contract.version).length ? (
        <Hint text={t('plat.agreement.earlier', { count: contract.acknowledgments.filter((a) => a.version !== contract.version).length })} />
      ) : null}

      {contract.status === 'pending_signature' ? (
        <View style={{ gap: 12 }}>
          {!iSigned ? (
            <>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('rental.contract.signHint')}</Text>
              <FormField testID="signature-name" label={t('rental.contract.signPlaceholder')} value={name} onChangeText={setName} />
              <PrimaryButton
                testID="sign-contract"
                title={t('rental.contract.sign')}
                icon="edit-3"
                loading={sign.isPending}
                disabled={name.trim().length < 2}
                onPress={() => void run(() => sign.mutateAsync({ contractId: contract.id, data: { signatureName: name.trim(), version: contract.version } }))}
              />
            </>
          ) : null}
          {isOwner ? <ReviseForm contract={contract} /> : null}
          <PrimaryButton
            testID="cancel-contract"
            title={t('rental.contract.cancel')}
            icon="x"
            onPress={() =>
              confirmAction({
                title: t('rental.contract.cancel'), message: t('rental.contract.cancelConfirm'),
                confirmLabel: t('rental.contract.cancel'), cancelLabel: t('common.cancel'), destructive: true,
                onConfirm: () => void run(() => cancel.mutateAsync({ contractId: contract.id })),
              })
            }
          />
        </View>
      ) : null}

      {contract.status === 'active' ? <MoveIn contract={contract} /> : null}
      {showPayments ? <Payments contract={contract} isOwner={isOwner} /> : null}
      {!isOwner && contract.status === 'active' ? <IssueForm contract={contract} /> : null}
      {showPayments ? <ReviewBox contract={contract} isOwner={isOwner} /> : null}

      {isOwner && contract.status === 'active' ? (
        <PrimaryButton
          testID="end-contract"
          title={t('rental.contract.end')}
          icon="log-out"
          onPress={() =>
            confirmAction({
              title: t('rental.contract.end'), message: t('rental.contract.endConfirm'),
              confirmLabel: t('rental.contract.end'), cancelLabel: t('common.cancel'), destructive: true,
              onConfirm: () => void run(() => end.mutateAsync({ contractId: contract.id })),
            })
          }
        />
      ) : null}
    </>
  );
}

function Payments({ contract, isOwner }: { contract: Contract; isOwner: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  const payments = useGetContractPayments(contract.id, {
    query: { queryKey: getGetContractPaymentsQueryKey(contract.id), refetchInterval: 10_000 },
  });
  return (
    <>
      <Text style={[styles.h2, { color: colors.foreground }]}>{t('rental.contract.payments')}</Text>
      {payments.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
      {payments.data?.map((payment) => <PaymentRow key={payment.id} payment={payment} isOwner={isOwner} />)}
      <Hint text={t('plat.pay.notProcessed')} />
      {isOwner && contract.status === 'active' ? <AddPayment contract={contract} /> : null}
    </>
  );
}

function PaymentRow({ payment, isOwner }: { payment: Payment; isOwner: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<PaymentReportMethod>('cash');
  const [choosing, setChoosing] = useState(false);
  const report = useReportPayment();
  const confirm = useConfirmPayment();

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setChoosing(false);
      await invalidateRentalQueries(queryClient);
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <View testID={`payment-${payment.kind}`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]}>{payment.label}</Text>
        <StatusPill status={payment.overdue ? 'overdue' : payment.status} />
      </View>
      <Text style={[styles.value, { color: colors.cardForeground }]}>
        {formatRent(payment.amount, payment.currency)} · {formatDate(payment.dueDate)}
      </Text>
      {payment.status === 'reported' ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('plat.pay.reportedByStudent')}</Text> : null}
      {payment.status === 'paid' ? (
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t('rental.contract.receipt', { no: payment.receiptNo })} · {payment.paidAt ? formatDateTime(payment.paidAt) : ''}
        </Text>
      ) : null}
      {!isOwner && payment.status === 'due' ? (
        choosing ? (
          <View style={{ gap: 10 }}>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('rental.contract.payWith')}</Text>
            <ChipSelect
              options={(['cash', 'bank_transfer', 'mobile_wallet', 'other'] as const).map((value) => ({ value, label: t(`rental.method.${value}`) }))}
              value={method}
              onChange={(value) => value && setMethod(value)}
            />
            <PrimaryButton testID="send-payment-report" title={t('rental.contract.iPaid')} icon="check" loading={report.isPending} onPress={() => void run(() => report.mutateAsync({ paymentId: payment.id, data: { method } }))} />
          </View>
        ) : (
          <PrimaryButton testID="pay-button" title={t('rental.contract.iPaid')} icon="dollar-sign" onPress={() => setChoosing(true)} />
        )
      ) : null}
      {isOwner && payment.status !== 'paid' ? (
        <PrimaryButton testID="confirm-payment" title={t('rental.contract.confirmReceived')} icon="check-circle" loading={confirm.isPending} onPress={() => void run(() => confirm.mutateAsync({ paymentId: payment.id }))} />
      ) : null}
    </View>
  );
}

// The tenant reports a problem in the home (leak, broken AC...). The owner is notified in the chat.
function IssueForm({ contract }: { contract: Contract }) {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<'plumbing' | 'electric' | 'appliance' | 'internet' | 'other'>('other');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const create = useCreateMaintenanceRequest();

  if (!open) return <PrimaryButton testID="report-issue" title={t('issue.report')} icon="tool" onPress={() => setOpen(true)} />;

  const send = async () => {
    try {
      await create.mutateAsync({ data: { contractId: contract.id, category, title: title.trim(), description: description.trim() || undefined, photoUrl: photo ?? undefined } });
      setOpen(false);
      setTitle('');
      setDescription('');
      setPhoto(null);
      await invalidateRentalQueries(queryClient);
      notify(t('issue.sent'));
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.cardForeground }]}>{t('issue.report')}</Text>
      <ChipSelect options={(['plumbing', 'electric', 'appliance', 'internet', 'other'] as const).map((value) => ({ value, label: t(`issue.category.${value}`) }))} value={category} onChange={(value) => value && setCategory(value)} />
      <FormField testID="issue-title" label={t('issue.title')} value={title} onChangeText={setTitle} maxLength={120} />
      <FormField testID="issue-description" label={t('issue.description')} value={description} onChangeText={setDescription} multiline maxLength={1000} />
      <PrimaryButton title={photo ? t('issue.photoAdded') : t('issue.photo')} icon="camera" onPress={() => void pickAndUploadImage('maintenance').then((url) => url && setPhoto(url)).catch((err) => notify(getErrorMessage(err, t('common.somethingWentWrong'))))} />
      <PrimaryButton testID="send-issue" title={t('issue.send')} icon="send" disabled={title.trim().length < 3} loading={create.isPending} onPress={() => void send()} />
    </View>
  );
}

function ReviewBox({ contract, isOwner }: { contract: Contract; isOwner: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const create = useCreateReview();
  if (sent) return <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('rental.contract.reviewSent')}</Text>;

  const send = async () => {
    if (!rating) return;
    try {
      await create.mutateAsync({ data: { contractId: contract.id, rating, comment: comment.trim() || undefined } });
      setSent(true);
      await invalidateRentalQueries(queryClient);
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.cardForeground }]}>
        {isOwner ? t('rental.contract.reviewPersonStudent') : t('rental.contract.reviewPersonOwner')}
      </Text>
      <ChipSelect testID="rating" options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: `${'★'.repeat(n)}` }))} value={rating} onChange={setRating} />
      <FormField testID="review-comment" label={t('rental.contract.comment')} value={comment} onChangeText={setComment} multiline maxLength={1000} />
      <PrimaryButton testID="send-review" title={t('rental.contract.sendReview')} icon="star" disabled={!rating} loading={create.isPending} onPress={() => void send()} />
    </View>
  );
}

// Owner: change the terms BEFORE both sides acknowledged. This creates a new version and everybody acknowledges again.
function ReviseForm({ contract }: { contract: Contract }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [rent, setRent] = useState(String(contract.rentAmount));
  const [deposit, setDeposit] = useState(String(contract.depositAmount));
  const [rules, setRules] = useState('');
  const revise = useReviseContract();
  const run = useRun();
  if (!open) return <PrimaryButton testID="open-revise" title={t('plat.agreement.revise')} icon="edit-2" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Hint text={t('plat.agreement.reviseHint')} />
      <FormField testID="revise-rent" label={t('plat.offer.rent')} value={rent} onChangeText={setRent} keyboardType="number-pad" maxLength={12} />
      <FormField testID="revise-deposit" label={t('plat.offer.deposit')} value={deposit} onChangeText={setDeposit} keyboardType="number-pad" maxLength={12} />
      <FormField testID="revise-rules" label={t('plat.offer.rules')} value={rules} onChangeText={setRules} multiline maxLength={2000} />
      <PrimaryButton
        testID="send-revise"
        title={t('plat.agreement.reviseSend')}
        icon="check"
        loading={revise.isPending}
        onPress={() =>
          void run(() =>
            revise.mutateAsync({
              contractId: contract.id,
              data: { rentAmount: Number(rent) || undefined, depositAmount: Number(deposit), ...(rules.trim() ? { rules: rules.trim() } : {}) },
            }),
          ).then((ok) => ok && setOpen(false))
        }
      />
    </Card>
  );
}

// Move-in tasks of a confirmed rental. Each task belongs to one side (or either).
function MoveIn({ contract }: { contract: Contract }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const items = useGetMoveInChecklist(contract.id, { query: { queryKey: getGetMoveInChecklistQueryKey(contract.id) } });
  const toggle = useToggleMoveInItem();
  const run = useRun();
  const mine = user?.id === contract.owner.id ? 'owner' : 'student';
  return (
    <>
      <Text style={[styles.h2, { color: colors.foreground }]}>{t('plat.movein.title')}</Text>
      {items.data?.map((item) => {
        const allowed = item.key !== 'terms' && (item.responsible === 'either' || item.responsible === mine);
        return (
          <Pressable
            key={item.id}
            testID={`movein-${item.key}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.done, disabled: !allowed }}
            disabled={!allowed}
            onPress={() => void run(() => toggle.mutateAsync({ itemId: item.id }))}
            style={[styles.card, styles.checkRow, { backgroundColor: colors.card, borderColor: colors.border, opacity: allowed || item.done ? 1 : 0.7 }]}
          >
            <Feather name={item.done ? 'check-square' : 'square'} size={20} color={item.done ? '#2F7D5B' : colors.mutedForeground} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.value, { color: colors.cardForeground }]}>{item.label}</Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                {item.done ? (item.doneByName ? t('plat.movein.doneBy', { name: item.doneByName }) : t('plat.movein.doneAuto')) : t(`plat.movein.who.${item.responsible}`)}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </>
  );
}

// Owner: add a one-off charge (repair, late fee...) to the schedule.
function AddPayment({ contract }: { contract: Contract }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const create = useCreatePayment();
  const run = useRun();
  if (!open) return <PrimaryButton testID="add-payment" title={t('plat.pay.add')} icon="plus" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <FormField testID="payment-label" label={t('plat.pay.label')} value={label} onChangeText={setLabel} maxLength={80} />
      <FormField testID="payment-amount" label={t('plat.pay.amount', { currency: contract.currency })} value={amount} onChangeText={setAmount} keyboardType="number-pad" maxLength={12} />
      <PrimaryButton
        testID="save-payment"
        title={t('plat.pay.save')}
        icon="check"
        disabled={!label.trim() || !/^\d+$/.test(amount)}
        loading={create.isPending}
        onPress={() => void run(() => create.mutateAsync({ contractId: contract.id, data: { kind: 'other', label: label.trim(), amount: Number(amount), dueDate: addDays(todayKey(), 7) } })).then((ok) => { if (ok) { setOpen(false); setLabel(''); setAmount(''); } })}
      />
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View style={styles.rowBetween}>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.value, { color: colors.cardForeground, flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}

function Signature({ label, name, at }: { label: string; name: string | null; at: string | null }) {
  const { t } = useTranslation();
  const colors = useColors();
  return (
    <View style={{ gap: 2 }}>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.value, { color: name ? '#2F7D5B' : colors.mutedForeground }]}>
        {name && at ? t('rental.contract.signedBy', { name, date: formatDateTime(at) }) : t('rental.contract.notSigned')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 60 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  h1: { fontFamily: 'Inter_700Bold', fontSize: 20 },
  h2: { fontFamily: 'Inter_700Bold', fontSize: 15, marginTop: 6 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  terms: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20 },
  title: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 14 },
  value: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  hint: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});

export default function ContractScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="file-text" title={t('rental.contract.title')} reason={t('gate.reason.account')}>
      <ContractScreen />
    </RequireAuth>
  );
}
