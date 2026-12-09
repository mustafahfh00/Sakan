import { Feather } from '@expo/vector-icons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getGetActivityQueryKey,
  getGetApplicationsQueryKey,
  getGetContractsQueryKey,
  getGetDashboardQueryKey,
  getGetMaintenanceRequestsQueryKey,
  getGetViewingsQueryKey,
  useCancelViewing,
  useCompleteViewing,
  useGetActivity,
  useGetApplications,
  useGetContracts,
  useGetDashboard,
  useGetMaintenanceRequests,
  useGetViewings,
  useMarkViewingNoShow,
  useRespondToViewing,
  useRespondToViewingReschedule,
  useUpdateMaintenanceStatus,
  type Application,
  type Contract,
  type Dashboard,
  type MaintenanceRequest,
  type Viewing,
} from '@workspace/api-client-react';
import { AuthImage } from '@/components/AuthImage';
import { RequireAuth } from '@/components/AuthGate';
import { ChipSelect } from '@/components/ChipSelect';
import { Action, Card, Hint, Info, SectionTitle, useRun } from '@/components/RentalUI';
import { RescheduleSheet } from '@/components/RentalSheets';
import { StatusPill } from '@/components/StatusPill';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { dateTimeLabel } from '@/utils/baghdad';
import { confirmAction, notify } from '@/utils/dialogs';
import { downloadProtectedFile } from '@/utils/downloadFile';
import { getErrorMessage } from '@/utils/errors';
import { formatRent } from '@/utils/listings';
import { formatDate } from '@/utils/rentals';

/**
 * MY RENTALS (students) / MANAGE RENTALS (owners): the whole rental journey, organised in five tabs.
 *   Overview      what needs you now, the numbers, upcoming viewings, (owners) occupancy per home, and the timeline
 *   Viewings      confirm / decline / reschedule / cancel / complete, with times shown in Baghdad time
 *   Applications  one card per application; tap to review offers or send them
 *   Agreements    confirmed rentals and agreements waiting for acknowledgment
 *   Issues        maintenance requests
 * Which buttons you see depends on whether you are the student or the owner of each item.
 */
type Tab = 'overview' | 'viewings' | 'applications' | 'contracts' | 'maintenance';
const TABS: Tab[] = ['overview', 'viewings', 'applications', 'contracts', 'maintenance'];

function RentalsScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.includes(params.tab as Tab) ? (params.tab as Tab) : 'overview');
  const poll = { refetchInterval: 15_000 };
  const dashboard = useGetDashboard({ query: { queryKey: getGetDashboardQueryKey(), ...poll } });
  const viewings = useGetViewings({ query: { queryKey: getGetViewingsQueryKey(), ...poll } });
  const applications = useGetApplications(undefined, { query: { queryKey: getGetApplicationsQueryKey(), ...poll } });
  const contracts = useGetContracts({ query: { queryKey: getGetContractsQueryKey(), ...poll } });
  const issues = useGetMaintenanceRequests({ query: { queryKey: getGetMaintenanceRequestsQueryKey(), ...poll } });
  const waiting = dashboard.data?.nextActions.length ?? 0;
  const countOf = (key: Tab) => (key === 'overview' ? (waiting ? waiting : 0) : { viewings, applications, contracts, maintenance: issues }[key]?.data?.length ?? 0);
  const current = tab === 'overview' ? dashboard : { viewings, applications, contracts, maintenance: issues }[tab];
  const isOwner = dashboard.data?.role === 'owner';

  return (
    <>
      <Stack.Screen options={{ title: isOwner ? t('plat.manage') : t('rental.title') }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll} contentContainerStyle={[styles.tabs, { borderColor: colors.border }]}>
        {TABS.map((key) => (
          <Pressable
            key={key}
            testID={`tab-${key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
            onPress={() => setTab(key)}
            style={[styles.tab, tab === key && { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.tabText, { color: tab === key ? colors.primaryForeground : colors.foreground }]}>
              {t(`rental.tab.${key}`)}{countOf(key) ? ` (${countOf(key)})` : ''}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={styles.content}>
        {current.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
        {current.isError ? <Text style={[styles.empty, { color: colors.destructive }]}>{t('common.somethingWentWrong')}</Text> : null}
        {tab !== 'overview' && !current.isLoading && !current.isError && !(current.data as unknown[] | undefined)?.length ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>{t(`rental.empty.${tab}`)}</Text>
        ) : null}
        {tab === 'overview' && dashboard.data ? <Overview dashboard={dashboard.data} onTab={setTab} /> : null}
        {tab === 'viewings' && viewings.data?.map((v) => <ViewingCard key={v.id} viewing={v} />)}
        {tab === 'applications' ? <Applications items={applications.data ?? []} isOwner={Boolean(isOwner)} /> : null}
        {tab === 'contracts' && contracts.data?.map((c) => <ContractCard key={c.id} contract={c} />)}
        {tab === 'maintenance' && issues.data?.map((i) => <IssueCard key={i.id} issue={i} />)}
      </ScrollView>
    </>
  );
}

// ---------------------------------------------------------------- overview
function Overview({ dashboard, onTab }: { dashboard: Dashboard; onTab: (tab: Tab) => void }) {
  const { t } = useTranslation();
  const colors = useColors();
  const owner = dashboard.role === 'owner';
  const c = dashboard.counts;
  const tiles = owner
    ? [
        { key: 'pending', n: c.pendingViewingRequests, label: t('plat.dash.pendingViewings'), tab: 'viewings' as Tab },
        { key: 'upcoming', n: c.upcomingViewings, label: t('plat.dash.upcoming'), tab: 'viewings' as Tab },
        { key: 'apps', n: c.openApplications, label: t('plat.dash.applications'), tab: 'applications' as Tab },
        { key: 'offers', n: c.pendingOffers, label: t('plat.dash.offers'), tab: 'applications' as Tab },
        { key: 'rentals', n: c.activeRentals, label: t('plat.dash.rentals'), tab: 'contracts' as Tab },
        { key: 'occupied', n: c.rentedListings, label: t('plat.dash.occupied'), tab: 'overview' as Tab },
      ]
    : [
        { key: 'upcoming', n: c.upcomingViewings, label: t('plat.dash.upcoming'), tab: 'viewings' as Tab },
        { key: 'apps', n: c.openApplications, label: t('plat.dash.applications'), tab: 'applications' as Tab },
        { key: 'offers', n: c.pendingOffers, label: t('plat.dash.offers'), tab: 'applications' as Tab },
        { key: 'rentals', n: c.activeRentals, label: t('plat.dash.rentals'), tab: 'contracts' as Tab },
      ];
  const activity = useGetActivity(undefined, { query: { queryKey: getGetActivityQueryKey() } });

  return (
    <View style={{ gap: 12 }}>
      <SectionTitle text={t('plat.dash.needsYou')} />
      {dashboard.nextActions.length === 0 ? <Hint text={t('plat.dash.allClear')} /> : null}
      {dashboard.nextActions.map((a, i) => (
        <Pressable
          key={`${a.kind}-${i}`}
          testID={`next-${a.kind}`}
          accessibilityRole="button"
          onPress={() => router.push(a.link as never)}
          style={[styles.nextRow, { backgroundColor: colors.card, borderColor: colors.accent }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.cardForeground }]}>{a.title}</Text>
            {a.subtitle ? <Text style={[styles.sub, { color: colors.mutedForeground }]}>{a.subtitle}</Text> : null}
          </View>
          <Feather name="chevron-right" size={18} color={colors.primary} />
        </Pressable>
      ))}

      <View style={styles.tiles}>
        {tiles.map((tile) => (
          <Pressable key={tile.key} testID={`tile-${tile.key}`} onPress={() => onTab(tile.tab)} style={[styles.tile, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.tileNumber, { color: colors.primary }]}>{tile.n}</Text>
            <Text style={[styles.tileLabel, { color: colors.mutedForeground }]}>{tile.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.actions}>
        {owner ? <Action testID="go-availability" label={t('plat.dash.setHours')} onPress={() => router.push('/availability')} /> : <Action testID="go-saved" label={t('plat.dash.saved', { count: c.savedProperties })} onPress={() => router.push('/saved')} />}
        {!owner ? <Action testID="go-availability" tone="plain" label={t('plat.dash.mySchedule')} onPress={() => router.push('/availability')} /> : <Action tone="plain" label={t('menu.myListings')} onPress={() => router.push('/my-listings')} />}
      </View>

      {dashboard.upcomingViewings.length ? (
        <>
          <SectionTitle text={t('plat.dash.upcomingViewings')} />
          {dashboard.upcomingViewings.map((v) => <ViewingCard key={v.id} viewing={v} />)}
        </>
      ) : null}

      {owner && dashboard.properties.length ? (
        <>
          <SectionTitle text={t('plat.dash.properties')} />
          {dashboard.properties.map((p) => (
            <Card key={p.listing.id} testID={`property-${p.listing.id}`} onPress={() => router.push(`/listings/${p.listing.id}`)}>
              <View style={styles.rowBetween}>
                <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={1}>{p.listing.title}</Text>
                <StatusPill status={p.listing.status === 'rented' ? 'active' : p.listing.status === 'active' ? 'confirmed' : 'ended'} />
              </View>
              <Info icon="users" text={t('plat.dash.occupancy', { used: p.occupiedPlaces, total: p.capacity })} />
              <Info icon="file-text" text={t('plat.dash.openApps', { count: p.openApplications })} />
              <Info icon="calendar" text={t('plat.dash.viewingsCount', { count: p.upcomingViewings })} />
            </Card>
          ))}
        </>
      ) : null}

      <SectionTitle text={t('plat.dash.timeline')} />
      {activity.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
      {!activity.isLoading && !activity.data?.length ? <Hint text={t('plat.dash.noActivity')} /> : null}
      {activity.data?.slice(0, 15).map((e) => (
        <View key={e.id} style={styles.event}>
          <View style={[styles.dot, { backgroundColor: colors.primary }]} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.eventText, { color: colors.cardForeground }]}>{e.text}</Text>
            <Text style={[styles.sub, { color: colors.mutedForeground }]}>{e.listing ? `${e.listing.title} · ` : ''}{dateTimeLabel(e.createdAt)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- viewings
function ViewingCard({ viewing }: { viewing: Viewing }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { user, token } = useAuth();
  const run = useRun();
  const respond = useRespondToViewing();
  const cancel = useCancelViewing();
  const complete = useCompleteViewing();
  const noShow = useMarkViewingNoShow();
  const answerMove = useRespondToViewingReschedule();
  const [moving, setMoving] = useState(false);
  const isOwner = user?.id === viewing.owner.id;
  const other = isOwner ? viewing.student : viewing.owner;
  const open = ['pending', 'confirmed', 'reschedule_requested'].includes(viewing.status);
  const started = new Date(viewing.scheduledAt).getTime() < Date.now();
  const busy = respond.isPending || cancel.isPending || complete.isPending || noShow.isPending || answerMove.isPending;
  const theirProposal = viewing.status === 'reschedule_requested' && viewing.proposedById !== user?.id;

  const addToCalendar = async () => {
    try {
      const saved = await downloadProtectedFile(`/api/viewings/${viewing.id}/calendar.ics`, token ?? '', 'sakan-viewing.ics');
      if (!saved) notify(t('plat.calendarWebOnly'));
    } catch (err) {
      notify(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <Card testID={`viewing-${viewing.id}`}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={1}>{viewing.listing.title}</Text>
        <StatusPill status={viewing.status} />
      </View>
      <Info icon="calendar" text={`${dateTimeLabel(viewing.scheduledAt)} · ${t(`rental.mode.${viewing.mode}`)}`} strong />
      <Info icon="user" text={t('rental.viewing.with', { name: other.fullName })} />
      {viewing.note ? <Info icon="message-square" text={viewing.note} /> : null}
      {viewing.ownerNote ? <Info icon="corner-down-right" text={viewing.ownerNote} /> : null}
      {viewing.status === 'reschedule_requested' && viewing.proposedAt ? (
        <Info icon="clock" text={theirProposal ? t('plat.resched.theyPropose', { when: dateTimeLabel(viewing.proposedAt) }) : t('plat.resched.youPropose', { when: dateTimeLabel(viewing.proposedAt) })} />
      ) : null}
      <View style={styles.actions}>
        {isOwner && viewing.status === 'pending' ? (
          <>
            <Action testID="viewing-confirm" disabled={busy} label={t('rental.viewing.confirm')} onPress={() => void run(() => respond.mutateAsync({ viewingId: viewing.id, data: { action: 'confirm' } }))} />
            <Action testID="viewing-decline" disabled={busy} tone="danger" label={t('rental.viewing.decline')} onPress={() => void run(() => respond.mutateAsync({ viewingId: viewing.id, data: { action: 'decline' } }))} />
          </>
        ) : null}
        {theirProposal ? (
          <>
            <Action testID="reschedule-accept" disabled={busy} label={t('plat.resched.accept')} onPress={() => void run(() => answerMove.mutateAsync({ viewingId: viewing.id, data: { accept: true } }))} />
            <Action testID="reschedule-decline" disabled={busy} tone="danger" label={t('plat.resched.decline')} onPress={() => void run(() => answerMove.mutateAsync({ viewingId: viewing.id, data: { accept: false } }))} />
          </>
        ) : null}
        {viewing.status === 'confirmed' ? (
          <>
            {isOwner ? <Action testID="viewing-complete" disabled={busy} label={t('rental.viewing.complete')} onPress={() => void run(() => complete.mutateAsync({ viewingId: viewing.id }))} /> : null}
            <Action testID="viewing-reschedule" disabled={busy} tone="plain" label={t('plat.resched.ask')} onPress={() => setMoving(true)} />
            <Action testID="viewing-calendar" tone="plain" label={t('plat.addToCalendar')} onPress={() => void addToCalendar()} />
            {isOwner && started ? <Action testID="viewing-no-show" disabled={busy} tone="danger" label={t('plat.noShow')} onPress={() => void run(() => noShow.mutateAsync({ viewingId: viewing.id }))} /> : null}
          </>
        ) : null}
        {open ? (
          <Action
            testID="viewing-cancel"
            tone="danger"
            disabled={busy}
            label={t('rental.viewing.cancel')}
            onPress={() => confirmAction({ title: t('rental.viewing.cancel'), message: viewing.listing.title, confirmLabel: t('rental.viewing.cancel'), cancelLabel: t('common.cancel'), destructive: true, onConfirm: () => void run(() => cancel.mutateAsync({ viewingId: viewing.id })) })}
          />
        ) : null}
        {viewing.status === 'completed' && !isOwner ? <Action testID="viewing-apply" label={t('plat.applyAfterViewing')} onPress={() => router.push(`/listings/${viewing.listing.id}`)} /> : null}
      </View>
      {moving ? <RescheduleSheet viewing={viewing} visible onClose={() => setMoving(false)} /> : null}
    </Card>
  );
}

// ---------------------------------------------------------------- applications
const FILTERS = ['all', 'action', 'open', 'closed'] as const;
const OPEN = ['submitted', 'under_review', 'clarification_requested', 'offer_received'];

function Applications({ items, isOwner }: { items: Application[]; isOwner: boolean }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [home, setHome] = useState<string | null>(null);
  const { user } = useAuth();
  const homes = [...new Map(items.map((a) => [a.listing.id, a.listing.title])).entries()];
  const needsMe = (a: Application) =>
    isOwner ? a.status === 'submitted' || a.offers.some((o) => o.status === 'changes_requested') : a.status === 'clarification_requested' || a.offers.some((o) => o.status === 'pending');
  const shown = items.filter((a) => (home ? a.listing.id === home : true) && (filter === 'all' ? true : filter === 'action' ? needsMe(a) : filter === 'open' ? OPEN.includes(a.status) : !OPEN.includes(a.status)));
  return (
    <View style={{ gap: 12 }}>
      <ChipSelect testID="app-filter" options={FILTERS.map((f) => ({ value: f, label: t(`plat.filter.${f}`) }))} value={filter} onChange={(v) => v && setFilter(v)} />
      {isOwner && homes.length > 1 ? <ChipSelect testID="app-home" allowNone options={homes.map(([id, title]) => ({ value: id, label: title.slice(0, 24) }))} value={home} onChange={setHome} /> : null}
      {shown.map((a) => <ApplicationCard key={a.id} application={a} mine={user?.id === a.owner.id} action={needsMe(a)} />)}
      {items.length > 0 && shown.length === 0 ? <Text style={[styles.empty, { color: '#667786' }]}>{t('plat.filter.none')}</Text> : null}
    </View>
  );
}

function ApplicationCard({ application, mine, action }: { application: Application; mine: boolean; action: boolean }) {
  const { t } = useTranslation();
  const colors = useColors();
  const other = mine ? application.student : application.owner;
  return (
    <Card testID={`application-${application.id}`} onPress={() => router.push(`/applications/${application.id}`)}>
      <View style={styles.rowBetween}>
        <Text style={[styles.title, { color: colors.cardForeground }]} numberOfLines={1}>{application.listing.title}</Text>
        <StatusPill status={application.status} />
      </View>
      <Info icon="user" text={other.fullName} />
      <Info icon="calendar" text={t('rental.apply.summary', { date: formatDate(application.moveInDate), months: application.leaseMonths, people: application.occupants })} />
      <Info icon="credit-card" text={`${formatRent(application.listing.rentAmount, application.listing.currency)} ${t('listings.perMonth')}`} />
      {application.offers[0] ? <Info icon="gift" text={t('plat.offer.latest', { n: application.offers[0].version, status: t(`rental.status.${application.offers[0].status}`) })} /> : null}
      {action ? <Text style={[styles.badge, { color: colors.accentForeground, backgroundColor: colors.accent }]}>{t('plat.needsYou')}</Text> : null}
    </Card>
  );
}

// ---------------------------------------------------------------- agreements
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
      <Info icon="hash" text={`${contract.referenceNo ?? '—'} · v${contract.version}`} />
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
      {issue.photoUrl ? <AuthImage url={issue.photoUrl} style={{ width: '100%', height: 160, borderRadius: 12 }} /> : null}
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

const styles = StyleSheet.create({
  tabScroll: { flexGrow: 0 },
  tabs: { margin: 16, marginBottom: 0, borderWidth: 1, borderRadius: 14, padding: 4, gap: 4 },
  tab: { minHeight: 38, minWidth: 84, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  empty: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center', marginTop: 30, lineHeight: 19 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 15 },
  sub: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderRadius: 14, padding: 13 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '30%', borderWidth: 1, borderRadius: 14, padding: 12, alignItems: 'center', gap: 2 },
  tileNumber: { fontFamily: 'Inter_700Bold', fontSize: 24 },
  tileLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 11, textAlign: 'center' },
  event: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  eventText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  badge: { alignSelf: 'flex-start', fontFamily: 'Inter_700Bold', fontSize: 11, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' },
});

export default function RentalsScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="key" title={t('rental.title')} reason={t('gate.reason.account')}>
      <RentalsScreen />
    </RequireAuth>
  );
}
