import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getGetApplicationsQueryKey,
  getGetContractsQueryKey,
  getGetViewingsQueryKey,
  resolveApiUrl,
  useCancelViewing,
  useCompleteViewing,
  useCreateContract,
  useDecideApplication,
  useGetApplications,
  useGetContracts,
  getGetMaintenanceRequestsQueryKey,
  useGetMaintenanceRequests,
  useUpdateMaintenanceStatus,
  useGetViewings,
  type MaintenanceRequest,
  useRespondToViewing,
  useWithdrawApplication,
  type Application,
  type Contract,
  type Viewing,
} from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { confirmAction, notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';
import { formatRent } from '@/utils/listings';
import { formatDate, formatDateTime, invalidateRentalQueries } from '@/utils/rentals';

/**
 * MY RENTALS: the whole rental journey in one place, as three tabs.
 *   Viewings      → students: see/cancel requests · owners: confirm, decline, suggest a new time, mark done
 *   Applications  → students: withdraw · owners: accept/reject, then "Create contract"
 *   Contracts     → open one to read it, sign it, track payments and leave a review
 * Which buttons you see depends on whether you are the student or the owner of each item.
 */
type Tab = 'viewings' | 'applications' | 'contracts' | 'maintenance';

function RentalsScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const [tab, setTab] = useState<Tab>('viewings');
  const viewings = useGetViewings({ query: { queryKey: getGetViewingsQueryKey(), refetchInterval: 15_000 } });
  const applications = useGetApplications({ query: { queryKey: getGetApplicationsQueryKey(), refetchInterval: 15_000 } });
  const contracts = useGetContracts({ query: { queryKey: getGetContractsQueryKey(), refetchInterval: 15_000 } });
  const issues = useGetMaintenanceRequests({ query: { queryKey: getGetMaintenanceRequestsQueryKey(), refetchInterval: 15_000 } });
  const sources = { viewings, applications, contracts, maintenance: issues };
  const current = sources[tab];

  return (
    <>
      <Stack.Screen options={{ title: t('rental.title') }} />
      <View style={[styles.tabs, { borderColor: colors.border }]}>
        {(['viewings', 'applications', 'contracts', 'maintenance'] as const).map((key) => (
          <Pressable
            key={key}
            testID={`tab-${key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
            onPress={() => setTab(key)}
            style={[styles.tab, tab === key && { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.tabText, { color: tab === key ? colors.primaryForeground : colors.foreground }]}>
              {t(`rental.tab.${key}`)} {sources[key].data?.length ? `(${sources[key].data!.length})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {current.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
        {!current.isLoading && !current.data?.length ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>{t(`rental.empty.${tab}`)}</Text>
        ) : null}
        {tab === 'viewings' && viewings.data?.map((v) => <ViewingCard key={v.id} viewing={v} />)}
        {tab === 'applications' && applications.data?.map((a) => <ApplicationCard key={a.id} application={a} />)}
        {tab === 'contracts' && contracts.data?.map((c) => <ContractCard key={c.id} contract={c} />)}
        {tab === 'maintenance' && issues.data?.map((i) => <IssueCard key={i.id} issue={i} />)}
      </ScrollView>
    </>
  );
}

// ---------------------------------------------------------------- small building blocks
function Card({ children, onPress, testID }: { children: React.ReactNode; onPress?: () => void; testID?: string }) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      disabled={!onPress}
      onPress={onPress}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      {children}
    </Pressable>
  );
}

function Action({ label, onPress, tone = 'primary', disabled, testID }: { label: string; onPress: () => void; tone?: 'primary' | 'danger' | 'plain'; disabled?: boolean; testID?: string }) {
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

// Runs a request, refreshes the rental lists, and shows the server's message if it fails.
function useRun() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  return async (action: () => Promise<unknown>) => {
    try {
      await action();
      await invalidateRentalQueries(queryClient);
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };
}

// ---------------------------------------------------------------- viewings
function ViewingCard({ viewing }: { viewing: Viewing }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const run = useRun();
  const respond = useRespondToViewing();
  const cancel = useCancelViewing();
  const complete = useCompleteViewing();
  const mine = user?.id === viewing.owner.id;
  const other = mine ? viewing.student : viewing.owner;
  const open = viewing.status === 'pending' || viewing.status === 'confirmed';
  const busy = respond.isPending || cancel.isPending || complete.isPending;

  const tomorrow = () => new Date(new Date(viewing.scheduledAt).getTime() + 86_400_000).toISOString();

  return (
    <Card testID={`viewing-${viewing.id}`}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={1}>{viewing.listing.title}</Text>
        <StatusPill status={viewing.status} />
      </View>
      <Info icon="calendar" text={`${formatDateTime(viewing.scheduledAt)} · ${t(`rental.mode.${viewing.mode}`)}`} />
      <Info icon="user" text={t('rental.viewing.with', { name: other.fullName })} />
      {viewing.note ? <Info icon="message-square" text={viewing.note} /> : null}
      {viewing.ownerNote ? <Info icon="corner-down-right" text={viewing.ownerNote} /> : null}
      <View style={styles.actions}>
        {mine && viewing.status === 'pending' ? (
          <>
            <Action testID="viewing-confirm" disabled={busy} label={t('rental.viewing.confirm')} onPress={() => void run(() => respond.mutateAsync({ viewingId: viewing.id, data: { action: 'confirm' } }))} />
            <Action testID="viewing-reschedule" disabled={busy} tone="plain" label={t('rental.viewing.reschedule')} onPress={() => void run(() => respond.mutateAsync({ viewingId: viewing.id, data: { action: 'reschedule', scheduledAt: tomorrow() } }))} />
            <Action testID="viewing-decline" disabled={busy} tone="danger" label={t('rental.viewing.decline')} onPress={() => void run(() => respond.mutateAsync({ viewingId: viewing.id, data: { action: 'decline' } }))} />
          </>
        ) : null}
        {mine && viewing.status === 'confirmed' ? (
          <Action testID="viewing-complete" disabled={busy} label={t('rental.viewing.complete')} onPress={() => void run(() => complete.mutateAsync({ viewingId: viewing.id }))} />
        ) : null}
        {open ? (
          <Action
            testID="viewing-cancel"
            tone="danger"
            disabled={busy}
            label={t('rental.viewing.cancel')}
            onPress={() =>
              confirmAction({
                title: t('rental.viewing.cancel'), message: viewing.listing.title,
                confirmLabel: t('rental.viewing.cancel'), cancelLabel: t('common.cancel'), destructive: true,
                onConfirm: () => void run(() => cancel.mutateAsync({ viewingId: viewing.id })),
              })
            }
          />
        ) : null}
      </View>
    </Card>
  );
}

// ---------------------------------------------------------------- applications
function ApplicationCard({ application }: { application: Application }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const run = useRun();
  const decide = useDecideApplication();
  const withdraw = useWithdrawApplication();
  const create = useCreateContract();
  const mine = user?.id === application.owner.id;
  const other = mine ? application.student : application.owner;
  const busy = decide.isPending || withdraw.isPending || create.isPending;

  return (
    <Card testID={`application-${application.id}`}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={1}>{application.listing.title}</Text>
        <StatusPill status={application.status} />
      </View>
      <Info icon="user" text={other.fullName} />
      <Info
        icon="calendar"
        text={t('rental.apply.summary', { date: formatDate(application.moveInDate), months: application.leaseMonths, people: application.occupants })}
      />
      <Info icon="credit-card" text={`${formatRent(application.listing.rentAmount, application.listing.currency)} ${t('listings.perMonth')}`} />
      {application.message ? <Info icon="message-square" text={application.message} /> : null}
      <View style={styles.actions}>
        {mine && application.status === 'pending' ? (
          <>
            <Action testID="application-accept" disabled={busy} label={t('rental.apply.accept')} onPress={() => void run(() => decide.mutateAsync({ applicationId: application.id, data: { action: 'accept' } }))} />
            <Action testID="application-reject" disabled={busy} tone="danger" label={t('rental.apply.reject')} onPress={() => void run(() => decide.mutateAsync({ applicationId: application.id, data: { action: 'reject' } }))} />
          </>
        ) : null}
        {mine && application.status === 'accepted' ? (
          <Action
            testID="application-create-contract"
            disabled={busy}
            label={t('rental.apply.createContract')}
            onPress={() =>
              void run(async () => {
                const contract = await create.mutateAsync({ data: { applicationId: application.id } });
                router.push(`/contracts/${contract.id}`);
              })
            }
          />
        ) : null}
        {application.contractId ? (
          <Action testID="application-open-contract" label={t('rental.apply.openContract')} onPress={() => router.push(`/contracts/${application.contractId}`)} />
        ) : null}
        {!mine && (application.status === 'pending' || application.status === 'accepted') ? (
          <Action testID="application-withdraw" tone="danger" disabled={busy} label={t('rental.apply.withdraw')} onPress={() => void run(() => withdraw.mutateAsync({ applicationId: application.id }))} />
        ) : null}
      </View>
    </Card>
  );
}

// ---------------------------------------------------------------- contracts
function ContractCard({ contract }: { contract: Contract }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const mine = user?.id === contract.owner.id;
  return (
    <Card testID={`contract-${contract.id}`} onPress={() => router.push(`/contracts/${contract.id}`)}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={1}>{contract.listing.title}</Text>
        <StatusPill status={contract.status} />
      </View>
      <Info icon="user" text={(mine ? contract.student : contract.owner).fullName} />
      <Info icon="calendar" text={`${formatDate(contract.startDate)} → ${formatDate(contract.endDate)}`} />
      <Info icon="credit-card" text={t('rental.contract.perMonth', { amount: formatRent(contract.rentAmount, contract.currency) })} />
    </Card>
  );
}

// ---------------------------------------------------------------- maintenance
function IssueCard({ issue }: { issue: MaintenanceRequest }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const run = useRun();
  const update = useUpdateMaintenanceStatus();
  const mine = user?.id === issue.owner.id;
  const set = (status: 'seen' | 'in_progress' | 'fixed') => void run(() => update.mutateAsync({ requestId: issue.id, data: { status } }));
  return (
    <Card testID={`issue-${issue.id}`}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={1}>{issue.title}</Text>
        <StatusPill status={issue.status} />
      </View>
      <Info icon="home" text={`${issue.listing.title} · ${t(`issue.category.${issue.category}`)}`} />
      <Info icon="user" text={(mine ? issue.author : issue.owner).fullName} />
      {issue.description ? <Info icon="message-square" text={issue.description} /> : null}
      {issue.ownerNote ? <Info icon="corner-down-right" text={issue.ownerNote} /> : null}
      {issue.photoUrl ? <Image source={{ uri: resolveApiUrl(issue.photoUrl) }} style={{ width: '100%', height: 160, borderRadius: 12 }} contentFit="cover" /> : null}
      {mine && issue.status !== 'fixed' ? (
        <View style={styles.actions}>
          {issue.status === 'open' ? <Action testID="issue-seen" disabled={update.isPending} tone="plain" label={t('issue.seen')} onPress={() => set('seen')} /> : null}
          {issue.status !== 'in_progress' ? <Action testID="issue-progress" disabled={update.isPending} tone="plain" label={t('issue.inProgress')} onPress={() => set('in_progress')} /> : null}
          <Action testID="issue-fixed" disabled={update.isPending} label={t('issue.fixed')} onPress={() => set('fixed')} />
        </View>
      ) : null}
    </Card>
  );
}

function Info({ icon, text }: { icon: React.ComponentProps<typeof Feather>['name']; text: string }) {
  const colors = useColors();
  return (
    <View style={styles.info}>
      <Feather name={icon} size={14} color={colors.mutedForeground} />
      <Text style={[styles.infoText, { color: colors.cardForeground }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', margin: 16, marginBottom: 0, borderWidth: 1, borderRadius: 14, padding: 4, gap: 4 },
  tab: { flex: 1, minHeight: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  content: { padding: 16, gap: 12 },
  empty: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center', marginTop: 30, lineHeight: 19 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 15 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  action: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
});

export default function RentalsScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="key" title={t('rental.title')} reason={t('gate.reason.account')}>
      <RentalsScreen />
    </RequireAuth>
  );
}
