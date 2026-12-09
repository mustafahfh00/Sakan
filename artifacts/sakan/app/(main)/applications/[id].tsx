import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getGetApplicationQueryKey,
  useClarifyApplication,
  useGetApplication,
  useRespondToOffer,
  useReviewApplication,
  useWithdrawApplication,
  useWithdrawOffer,
  type Application,
  type Offer,
} from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { FormField } from '@/components/FormField';
import { Action, Card, ErrorText, Hint, Info, SectionTitle, useRun } from '@/components/RentalUI';
import { OfferSheet } from '@/components/RentalSheets';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { dateTimeLabel } from '@/utils/baghdad';
import { confirmAction } from '@/utils/dialogs';
import { formatRent } from '@/utils/listings';
import { formatDate } from '@/utils/rentals';

/**
 * ONE RENTAL APPLICATION, for both people.
 *   Student: sees the status, answers the owner's question, reviews offers (accept / ask for changes / decline), withdraws.
 *   Owner:   starts reviewing, asks a question, declines, or sends an offer (a later change = a NEW offer version).
 * A box at the top always says what happens next. Every important step is listed in the timeline at the bottom.
 */
const OPEN = ['submitted', 'under_review', 'clarification_requested', 'offer_received'];

function ApplicationScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useGetApplication(id, { query: { queryKey: getGetApplicationQueryKey(id), refetchInterval: 15_000 } });
  const app = query.data;
  if (query.isLoading) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;
  if (!app) return <Text style={[styles.empty, { color: colors.destructive }]}>{t('plat.app.notFound')}</Text>;
  const isOwner = user?.id === app.owner.id;
  return (
    <>
      <Stack.Screen options={{ title: t('plat.app.title') }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Header app={app} isOwner={isOwner} />
        <NextStep app={app} isOwner={isOwner} />
        {isOwner ? <OwnerActions app={app} /> : <StudentActions app={app} />}
        <Offers app={app} isOwner={isOwner} />
        <Details app={app} isOwner={isOwner} />
        <Timeline app={app} />
      </ScrollView>
    </>
  );
}

function Header({ app, isOwner }: { app: Application; isOwner: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  return (
    <Card testID="application-header" onPress={() => router.push(`/listings/${app.listing.id}`)}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={2}>{app.listing.title}</Text>
        <StatusPill status={app.status} />
      </View>
      <Info icon="user" text={isOwner ? t('plat.app.applicant', { name: app.student.fullName }) : t('plat.app.ownerIs', { name: app.owner.fullName })} />
      <Info icon="credit-card" text={`${formatRent(app.listing.rentAmount, app.listing.currency)} ${t('listings.perMonth')}`} />
      {OPEN.includes(app.status) ? <Info icon="clock" text={t('plat.app.expires', { when: dateTimeLabel(app.expiresAt) })} /> : null}
    </Card>
  );
}

// "What happens next": plain words for the current status and the current person.
function NextStep({ app, isOwner }: { app: Application; isOwner: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  const key = `plat.app.next.${isOwner ? 'owner' : 'student'}.${app.status}`;
  const pendingOffer = app.offers.find((o) => o.status === 'pending');
  const changes = app.offers.find((o) => o.status === 'changes_requested');
  const variant = app.status === 'offer_received' && app.contractId ? 'agreement' : app.status === 'offer_received' && changes && !pendingOffer ? 'changes' : app.status;
  return (
    <View testID="next-step" style={[styles.next, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
      <Text style={[styles.nextLabel, { color: colors.mutedForeground }]}>{t('plat.app.whatNext')}</Text>
      <Text style={[styles.nextText, { color: colors.foreground }]}>
        {t(variant === app.status ? key : `plat.app.next.${isOwner ? 'owner' : 'student'}.${variant}`)}
      </Text>
    </View>
  );
}

function Details({ app, isOwner }: { app: Application; isOwner: boolean }) {
  const { t } = useTranslation();
  return (
    <Card>
      <SectionTitle text={t('plat.app.details')} />
      <Info icon="calendar" text={t('rental.apply.summary', { date: formatDate(app.moveInDate), months: app.leaseMonths, people: app.occupants })} />
      {app.budgetMonthly ? <Info icon="credit-card" text={t('plat.apply.budgetLine', { amount: formatRent(app.budgetMonthly, app.listing.currency) })} /> : null}
      <Info icon="users" text={app.livingWithRoommates ? t('plat.apply.withRoommates') : t('plat.apply.alone')} />
      {app.requirements ? <Info icon="list" text={app.requirements} /> : null}
      {app.message ? <Info icon="message-square" text={app.message} /> : null}
      {app.clarificationNote ? <Info icon="help-circle" text={`${isOwner ? t('plat.app.youAsked') : t('plat.app.ownerAsked')}: ${app.clarificationNote}`} /> : null}
      {app.clarificationReply ? <Info icon="corner-down-right" text={`${t('plat.app.reply')}: ${app.clarificationReply}`} /> : null}
    </Card>
  );
}

// ---------------------------------------------------------------- owner
function OwnerActions({ app }: { app: Application }) {
  const { t } = useTranslation();
  const run = useRun();
  const review = useReviewApplication();
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const [offering, setOffering] = useState(false);
  const open = OPEN.includes(app.status);
  const agreementActive = Boolean(app.contractId);
  const last = app.offers.find((o) => o.status === 'pending' || o.status === 'changes_requested');
  const act = (action: 'under_review' | 'decline' | 'request_clarification', note?: string) =>
    run(() => review.mutateAsync({ applicationId: app.id, data: { action, note } }));
  if (!open && !app.contractId) return null;
  return (
    <Card testID="owner-actions">
      <SectionTitle text={t('plat.app.yourActions')} />
      <View style={styles.actions}>
        {app.status === 'submitted' ? <Action testID="start-review" disabled={review.isPending} label={t('plat.app.startReview')} onPress={() => void act('under_review')} /> : null}
        {open && !agreementActive ? <Action testID="open-offer" label={last ? t('plat.offer.revise') : t('plat.offer.create')} onPress={() => setOffering(true)} /> : null}
        {open && !agreementActive && app.status !== 'clarification_requested' ? <Action testID="ask-question" tone="plain" label={t('plat.app.ask')} onPress={() => setAsking(!asking)} /> : null}
        {open && !agreementActive ? (
          <Action
            testID="decline-application"
            tone="danger"
            disabled={review.isPending}
            label={t('rental.viewing.decline')}
            onPress={() => confirmAction({ title: t('plat.app.declineTitle'), message: app.student.fullName, confirmLabel: t('rental.viewing.decline'), cancelLabel: t('common.cancel'), destructive: true, onConfirm: () => void act('decline') })}
          />
        ) : null}
        {app.contractId ? <Action testID="open-agreement" label={t('plat.app.openAgreement')} onPress={() => router.push(`/contracts/${app.contractId}`)} /> : null}
      </View>
      {asking ? (
        <View style={{ gap: 8 }}>
          <FormField testID="question-text" label={t('plat.app.question')} value={question} onChangeText={setQuestion} multiline maxLength={500} />
          <Action testID="send-question" label={t('plat.app.sendQuestion')} disabled={!question.trim() || review.isPending} onPress={() => void act('request_clarification', question.trim()).then((ok) => { if (ok) { setAsking(false); setQuestion(''); } })} />
        </View>
      ) : null}
      <OfferSheet application={app} previous={last} visible={offering} onClose={() => setOffering(false)} />
    </Card>
  );
}

// ---------------------------------------------------------------- student
function StudentActions({ app }: { app: Application }) {
  const { t } = useTranslation();
  const run = useRun();
  const clarify = useClarifyApplication();
  const withdraw = useWithdrawApplication();
  const [reply, setReply] = useState('');
  const open = OPEN.includes(app.status) && !app.contractId;
  return (
    <>
      {app.status === 'clarification_requested' ? (
        <Card testID="reply-card">
          <SectionTitle text={t('plat.app.ownerQuestion')} />
          <Text style={styles.question}>{app.clarificationNote}</Text>
          <FormField testID="reply-text" label={t('plat.app.yourReply')} value={reply} onChangeText={setReply} multiline maxLength={500} />
          <Action testID="send-reply" label={t('plat.app.sendReply')} disabled={!reply.trim() || clarify.isPending} onPress={() => void run(() => clarify.mutateAsync({ applicationId: app.id, data: { reply: reply.trim() } })).then(() => setReply(''))} />
        </Card>
      ) : null}
      <View style={styles.actions}>
        {app.contractId ? <Action testID="open-agreement" label={t('plat.app.openAgreement')} onPress={() => router.push(`/contracts/${app.contractId}`)} /> : null}
        {open ? (
          <Action
            testID="withdraw-application"
            tone="danger"
            disabled={withdraw.isPending}
            label={t('rental.apply.withdraw')}
            onPress={() => confirmAction({ title: t('rental.apply.withdraw'), message: app.listing.title, confirmLabel: t('rental.apply.withdraw'), cancelLabel: t('common.cancel'), destructive: true, onConfirm: () => void run(() => withdraw.mutateAsync({ applicationId: app.id })) })}
          />
        ) : null}
      </View>
    </>
  );
}

// ---------------------------------------------------------------- offers
function Offers({ app, isOwner }: { app: Application; isOwner: boolean }) {
  const { t } = useTranslation();
  if (!app.offers.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionTitle text={t('plat.offer.heading')} />
      {app.offers.map((offer) => (
        <OfferCard key={offer.id} offer={offer} app={app} isOwner={isOwner} />
      ))}
    </View>
  );
}

function OfferCard({ offer, app, isOwner }: { offer: Offer; app: Application; isOwner: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  const run = useRun();
  const respond = useRespondToOffer();
  const withdraw = useWithdrawOffer();
  const [asking, setAsking] = useState<null | 'request_changes' | 'decline'>(null);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const answer = (action: 'accept' | 'decline' | 'request_changes', text?: string) =>
    run(() => respond.mutateAsync({ offerId: offer.id, data: { action, note: text } })).then((ok) => {
      if (ok && action === 'accept') router.push(`/applications/${app.id}`);
      return ok;
    });
  const live = offer.status === 'pending';
  return (
    <Card testID={`offer-${offer.version}`}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]}>{t('plat.offer.version', { n: offer.version })}</Text>
        <StatusPill status={offer.status} />
      </View>
      <Text style={[styles.meaning, { color: colors.mutedForeground }]}>{t(`plat.offer.meaning.${isOwner ? 'owner' : 'student'}.${offer.status}`)}</Text>
      <Info icon="credit-card" text={t('plat.offer.rentLine', { amount: formatRent(offer.rentAmount, offer.currency), frequency: t(`plat.offer.${offer.paymentFrequency}`) })} strong />
      <Info icon="shield" text={t('plat.offer.depositLine', { amount: formatRent(offer.depositAmount, offer.currency) })} />
      <Info icon="calendar" text={`${formatDate(offer.startDate)} → ${formatDate(offer.endDate)} (${t('rental.apply.monthsOption', { count: offer.leaseMonths })})`} />
      <Info icon="users" text={t('plat.offer.peopleLine', { count: offer.occupants })} />
      <Info icon="zap" text={offer.includedUtilities.length ? t('plat.offer.includes', { list: offer.includedUtilities.map((b) => t(`listings.bill.${b}`)).join(', ') }) : t('plat.offer.noUtilities')} />
      {offer.additionalCharges.map((c) => <Info key={c.label} icon="plus-circle" text={`${c.label}: ${formatRent(c.amount, offer.currency)}`} />)}
      {offer.rules ? <Info icon="list" text={offer.rules} /> : null}
      {offer.conditions ? <Info icon="file-text" text={offer.conditions} /> : null}
      {live ? <Info icon="clock" text={t('plat.offer.expires', { when: dateTimeLabel(offer.expiresAt) })} /> : null}
      {offer.studentNote ? <Info icon="message-square" text={`${t('plat.offer.studentNote')}: ${offer.studentNote}`} /> : null}
      {!isOwner && live ? (
        <>
          <View style={styles.actions}>
            <Action testID="accept-offer" disabled={respond.isPending} label={t('plat.offer.accept')} onPress={() => confirmAction({ title: t('plat.offer.accept'), message: t('plat.offer.acceptConfirm'), confirmLabel: t('plat.offer.accept'), cancelLabel: t('common.cancel'), onConfirm: () => void answer('accept') })} />
            <Action testID="ask-changes" tone="plain" label={t('plat.offer.askChanges')} onPress={() => setAsking(asking === 'request_changes' ? null : 'request_changes')} />
            <Action testID="decline-offer" tone="danger" label={t('rental.viewing.decline')} onPress={() => setAsking(asking === 'decline' ? null : 'decline')} />
          </View>
          {asking ? (
            <View style={{ gap: 8 }}>
              <FormField testID="offer-note" label={asking === 'request_changes' ? t('plat.offer.changesLabel') : t('plat.offer.declineLabel')} value={note} onChangeText={setNote} multiline maxLength={500} />
              {problem ? <ErrorText text={problem} /> : null}
              <Action
                testID="send-offer-answer"
                label={asking === 'request_changes' ? t('plat.offer.sendChanges') : t('plat.offer.sendDecline')}
                onPress={() => {
                  if (asking === 'request_changes' && !note.trim()) return setProblem(t('plat.offer.changesRequired'));
                  setProblem(null);
                  void answer(asking, note.trim() || undefined).then((ok) => { if (ok) { setAsking(null); setNote(''); } });
                }}
              />
            </View>
          ) : null}
        </>
      ) : null}
      {isOwner && (live || offer.status === 'changes_requested') ? (
        <View style={styles.actions}>
          <Action testID="withdraw-offer" tone="danger" disabled={withdraw.isPending} label={t('plat.offer.withdraw')} onPress={() => void run(() => withdraw.mutateAsync({ offerId: offer.id }))} />
        </View>
      ) : null}
      {offer.contractId ? <Action testID="offer-open-agreement" label={t('plat.app.openAgreement')} onPress={() => router.push(`/contracts/${offer.contractId}`)} /> : null}
    </Card>
  );
}

// ---------------------------------------------------------------- history
function Timeline({ app }: { app: Application }) {
  const { t } = useTranslation();
  const colors = useColors();
  if (!app.history.length) return null;
  return (
    <Card>
      <SectionTitle text={t('plat.app.history')} />
      {app.history.map((item) => (
        <View key={item.id} style={styles.event}>
          <View style={[styles.dot, { backgroundColor: colors.primary }]} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.eventText, { color: colors.cardForeground }]}>{item.text}</Text>
            <Text style={[styles.eventWhen, { color: colors.mutedForeground }]}>{dateTimeLabel(item.createdAt)}</Text>
          </View>
        </View>
      ))}
      <Hint text={t('plat.app.timezone')} />
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  empty: { fontFamily: 'Inter_500Medium', fontSize: 14, textAlign: 'center', marginTop: 40 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  next: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 4 },
  nextLabel: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
  nextText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, lineHeight: 20 },
  question: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  meaning: { fontFamily: 'Inter_500Medium', fontSize: 12.5, lineHeight: 17 },
  event: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  eventText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  eventWhen: { fontFamily: 'Inter_500Medium', fontSize: 11 },
});

export default function ApplicationGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="file-text" title={t('plat.app.title')} reason={t('gate.reason.account')}>
      <ApplicationScreen />
    </RequireAuth>
  );
}

// (Pressable is imported for future list rows; keep the import list tidy)
void Pressable;
