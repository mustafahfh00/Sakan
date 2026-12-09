import { AuthImage } from '@/components/AuthImage';
import { RequireAuth } from '@/components/AuthGate';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Redirect, Stack, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetAdminFeedbackQueryKey,
  getGetAdminReportsQueryKey,
  getGetAdminStatsQueryKey,
  getGetAdminVerificationsQueryKey,
  resolveApiUrl,
  useDecideVerification,
  useGetAdminFeedback,
  useGetAdminVerifications,
  type Verification,
  useGetAdminReports,
  useGetAdminStats,
  useResolveReport,
  useSetUserBanned,
  type AdminReport,
  type ReportStatus,
  type ResolveReportAction,
} from '@workspace/api-client-react';
import { ChipSelect } from '@/components/ChipSelect';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { confirmAction } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';

/**
 * ADMIN PANEL (admins only — the server also refuses non-admins with 403).
 * Top: platform statistics. Then two tabs:
 *   Reports  → open/resolved reports; each card has actions: dismiss, remove listing,
 *              delete message, ban/unban the responsible user.
 *   Feedback → what users wrote, with their star rating.
 */

type Tab = 'reports' | 'feedback' | 'verifications';

function AdminScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('reports');
  const [status, setStatus] = useState<ReportStatus>('open');
  const isAdmin = user?.role === 'admin';

  const stats = useGetAdminStats({ query: { queryKey: getGetAdminStatsQueryKey(), enabled: isAdmin } });
  const reports = useGetAdminReports({ status }, { query: { queryKey: getGetAdminReportsQueryKey({ status }), enabled: isAdmin } });
  const verifications = useGetAdminVerifications({ status: 'pending' }, { query: { queryKey: getGetAdminVerificationsQueryKey({ status: 'pending' }), enabled: isAdmin && tab === 'verifications' } });
  const feedback = useGetAdminFeedback({ query: { queryKey: getGetAdminFeedbackQueryKey(), enabled: isAdmin && tab === 'feedback' } });

  if (user && !isAdmin) return <Redirect href="/profile" />;

  const statKeys = ['students', 'owners', 'activeListings', 'openReports', 'conversations', 'messages', 'bannedUsers', 'averageRating', 'assistantQueries'] as const;

  return (
    <>
      <Stack.Screen options={{ title: t('admin.title') }} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]}
        refreshControl={
          <RefreshControl
            refreshing={stats.isRefetching || reports.isRefetching}
            onRefresh={() => void Promise.all([stats.refetch(), reports.refetch(), feedback.refetch()])}
            tintColor={colors.primary}
          />
        }
      >
        <Text style={[styles.section, { color: colors.foreground }]}>{t('admin.overview')}</Text>
        <View style={styles.statsGrid}>
          {statKeys.map((key) => (
            <View key={key} style={[styles.stat, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.statValue, { color: key === 'openReports' && (stats.data?.openReports ?? 0) > 0 ? colors.destructive : colors.foreground }]}>
                {stats.data ? (stats.data[key] ?? '–') : '…'}
              </Text>
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{t(`admin.stats.${key}`)}</Text>
            </View>
          ))}
        </View>

        <ChipSelect
          testID="admin-tab"
          options={[
            { value: 'reports' as const, label: t('admin.reports') },
            { value: 'feedback' as const, label: t('admin.feedback') },
            { value: 'verifications' as const, label: t('admin.verifications') },
          ]}
          value={tab}
          onChange={(value) => value && setTab(value)}
        />

        {tab === 'reports' ? (
          <>
            <ChipSelect
              testID="admin-status"
              options={(['open', 'resolved', 'dismissed'] as const).map((value) => ({ value, label: t(`admin.status.${value}`) }))}
              value={status}
              onChange={(value) => value && setStatus(value)}
            />
            {reports.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
            {reports.data?.length === 0 ? <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('admin.empty')}</Text> : null}
            {reports.data?.map((report) => <ReportCard key={report.id} report={report} />)}
          </>
        ) : tab === 'verifications' ? (
          <>
            {verifications.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
            {verifications.data?.length === 0 ? <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('admin.empty')}</Text> : null}
            {verifications.data?.map((item) => <VerificationCard key={item.id} item={item} />)}
          </>
        ) : (
          <>
            {feedback.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
            {feedback.data?.length === 0 ? <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('admin.empty')}</Text> : null}
            {feedback.data?.map((item) => (
              <View key={item.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.stars, { color: colors.accent }]}>{'★'.repeat(item.rating)}{'☆'.repeat(5 - item.rating)}</Text>
                <Text style={[styles.body, { color: colors.cardForeground }]}>{item.text}</Text>
                <Text style={[styles.muted, { color: colors.mutedForeground }]}>
                  {item.user.fullName} · {new Date(item.createdAt).toLocaleDateString('en-GB')}
                </Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </>
  );
}

// One verification request: the document photo, who sent it, and Approve / Reject.
function VerificationCard({ item }: { item: Verification }) {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const decide = useDecideVerification();
  const run = (action: 'approve' | 'reject') =>
    void decide
      .mutateAsync({ verificationId: item.id, data: { action } })
      .then(() => queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === 'string' && (q.queryKey[0] as string).startsWith('/api/') }));
  return (
    <View testID={`verification-${item.id}`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.body, { color: colors.cardForeground }]}>{item.user.fullName} · {item.kind}</Text>
      <AuthImage url={item.documentUrl} style={{ width: '100%', height: 200, borderRadius: 12 }} />
      {item.note ? <Text style={[styles.muted, { color: colors.mutedForeground }]}>{item.note}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable testID="verification-approve" accessibilityRole="button" onPress={() => run('approve')}>
          <Text style={[styles.body, { color: '#2F7D5B', fontFamily: 'Inter_700Bold' }]}>{t('admin.approve')}</Text>
        </Pressable>
        <Pressable testID="verification-reject" accessibilityRole="button" onPress={() => run('reject')}>
          <Text style={[styles.body, { color: colors.destructive, fontFamily: 'Inter_700Bold' }]}>{t('admin.rejectVerification')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// One report: what was reported, why, by whom, and the admin's action buttons.
function ReportCard({ report }: { report: AdminReport }) {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const resolve = useResolveReport();
  const ban = useSetUserBanned();
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === 'string' && (q.queryKey[0] as string).startsWith('/api/admin') });

  // An admin decision: ask "Are you sure?", then POST /api/admin/reports/<id>/resolve and refresh.
  const act = (action: ResolveReportAction) =>
    confirmAction({
      title: t(`admin.action.${action}`),
      message: t('admin.confirm', { action: t(`admin.action.${action}`) }),
      confirmLabel: t(`admin.action.${action}`),
      cancelLabel: t('common.cancel'),
      destructive: action !== 'dismiss',
      onConfirm: () => {
        setError(null);
        resolve.mutateAsync({ reportId: report.id, data: { action } }).then(refresh, (err) => setError(getErrorMessage(err, '')));
      },
    });

  const actions: ResolveReportAction[] = [
    'dismiss',
    ...(report.targetType === 'listing' ? (['remove_listing'] as const) : []),
    ...(report.targetType === 'message' ? (['delete_message'] as const) : []),
    ...(report.targetOwnerId && !report.targetOwnerBanned ? (['ban_user'] as const) : []),
  ];

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.cardTop}>
        <View style={[styles.tag, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.tagText, { color: colors.secondaryForeground }]}>{t(`admin.target.${report.targetType}`)}</Text>
        </View>
        <Text style={[styles.reason, { color: colors.destructive }]}>{t(`report.reason.${report.reason}`)}</Text>
      </View>
      <Text style={[styles.label, { color: colors.cardForeground }]}>{report.targetLabel}</Text>
      {report.details ? <Text style={[styles.body, { color: colors.cardForeground }]}>{report.details}</Text> : null}
      <Text style={[styles.muted, { color: colors.mutedForeground }]}>
        {t('admin.reportedBy', { name: report.reporter.fullName })} · {new Date(report.createdAt).toLocaleDateString('en-GB')}
      </Text>
      {report.targetOwnerName ? (
        <Text style={[styles.muted, { color: colors.mutedForeground }]}>
          {t('admin.owner', { name: report.targetOwnerName })}
          {report.targetOwnerBanned ? ` · ${t('admin.banned')}` : ''}
        </Text>
      ) : null}

      <View style={styles.actions}>
        {report.targetType === 'listing' ? (
          <SmallButton icon="external-link" label={t('admin.openListing')} onPress={() => router.push(`/listings/${report.targetId}`)} />
        ) : null}
        {report.status === 'open'
          ? actions.map((action) => (
              <SmallButton key={action} icon={action === 'dismiss' ? 'x' : 'alert-octagon'} label={t(`admin.action.${action}`)}
                danger={action !== 'dismiss'} disabled={resolve.isPending} onPress={() => act(action)} />
            ))
          : null}
        {report.targetOwnerBanned && report.targetOwnerId ? (
          <SmallButton icon="unlock" label={t('admin.unban')} disabled={ban.isPending}
            onPress={() => ban.mutateAsync({ userId: report.targetOwnerId!, data: { banned: false } }).then(refresh)} />
        ) : null}
      </View>
      {error ? <Text style={[styles.muted, { color: colors.destructive }]}>{error}</Text> : null}
    </View>
  );
}

// A small action button (red when it's a dangerous action).
function SmallButton({ icon, label, onPress, danger = false, disabled = false }: {
  icon: React.ComponentProps<typeof Feather>['name']; label: string; onPress: () => void; danger?: boolean; disabled?: boolean;
}) {
  const colors = useColors();
  const color = danger ? colors.destructive : colors.primary;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.smallButton, { borderColor: color + '66', opacity: disabled ? 0.5 : 1 }]}>
      <Feather name={icon} size={13} color={color} />
      <Text style={[styles.smallButtonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14 },
  section: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { width: '31%', flexGrow: 1, borderWidth: 1, borderRadius: 14, padding: 11, gap: 3 },
  statValue: { fontFamily: 'Inter_700Bold', fontSize: 19 },
  statLabel: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 7 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tag: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  tagText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  reason: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  stars: { fontSize: 16, letterSpacing: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  smallButton: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7 },
  smallButtonText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
});

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function AdminScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="shield" title={t('profile.admin')} reason={t('gate.reason.account')}>
      <AdminScreen />
    </RequireAuth>
  );
}
