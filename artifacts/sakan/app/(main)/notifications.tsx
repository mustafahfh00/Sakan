import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getGetNotificationsQueryKey,
  getGetUnreadNotificationCountQueryKey,
  useGetNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  type Notification,
} from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { useColors } from '@/hooks/useColors';
import { timeAgo } from '@/utils/rentals';

/**
 * NOTIFICATIONS: what happened and what needs you. Tapping one marks it as read and opens the screen it is about
 * (the viewing list, an application, an agreement...). They live in the app only: no email or push is sent.
 */
const ICONS: Record<string, React.ComponentProps<typeof Feather>['name']> = {
  viewing_requested: 'calendar', viewing_confirmed: 'check-circle', viewing_declined: 'x-circle', viewing_cancelled: 'x-circle',
  viewing_reschedule_requested: 'clock', viewing_rescheduled: 'clock', viewing_reschedule_declined: 'clock', viewing_reminder: 'bell',
  viewing_completed: 'check', viewing_no_show: 'user-x', application_received: 'file-text', application_status: 'file-text',
  offer_received: 'gift', offer_accepted: 'thumbs-up', offer_declined: 'thumbs-down', offer_changes: 'edit-3', offer_withdrawn: 'rotate-ccw',
  offer_expired: 'clock', application_expired: 'clock', agreement_ready: 'file', agreement_awaiting: 'file', agreement_revised: 'edit',
  agreement_cancelled: 'x', rental_confirmed: 'home', rental_ended: 'key', payment_due: 'credit-card', payment_added: 'credit-card',
  payment_reported: 'dollar-sign', payment_confirmed: 'check-circle', maintenance_requested: 'tool', maintenance_updated: 'tool',
};

function NotificationsScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const list = useGetNotifications(undefined, { query: { queryKey: getGetNotificationsQueryKey(), refetchInterval: 20_000 } });
  const markOne = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: getGetNotificationsQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetUnreadNotificationCountQueryKey() }),
  ]);

  const open = async (n: Notification) => {
    if (!n.read) {
      await markOne.mutateAsync({ notificationId: n.id }).catch(() => undefined);
      void refresh();
    }
    if (n.link) router.push(n.link as never);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('plat.notifications'),
          headerRight: () =>
            list.data?.unreadCount ? (
              <Pressable testID="read-all" onPress={() => void markAll.mutateAsync().then(refresh)} hitSlop={8}>
                <Text style={{ color: colors.primary, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}>{t('plat.markAllRead')}</Text>
              </Pressable>
            ) : null,
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {list.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
        {list.isError ? <Text style={[styles.empty, { color: colors.destructive }]}>{t('common.somethingWentWrong')}</Text> : null}
        {!list.isLoading && !list.isError && !list.data?.items.length ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>{t('plat.noNotifications')}</Text>
        ) : null}
        {list.data?.items.map((n) => (
          <Pressable
            key={n.id}
            testID={`notification-${n.kind}`}
            accessibilityRole="button"
            onPress={() => void open(n)}
            style={[styles.row, { backgroundColor: n.read ? colors.card : colors.secondary, borderColor: colors.border }]}
          >
            <View style={[styles.icon, { backgroundColor: n.read ? colors.muted : colors.primary }]}>
              <Feather name={ICONS[n.kind] ?? 'bell'} size={16} color={n.read ? colors.mutedForeground : colors.primaryForeground} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, { color: colors.cardForeground, fontFamily: n.read ? 'Inter_500Medium' : 'Inter_700Bold' }]}>{n.title}</Text>
              {n.body ? <Text style={[styles.body, { color: colors.mutedForeground }]}>{n.body}</Text> : null}
              <Text style={[styles.when, { color: colors.mutedForeground }]}>{timeAgo(n.createdAt)}</Text>
            </View>
            {!n.read ? <View style={[styles.dot, { backgroundColor: colors.destructive }]} /> : null}
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  empty: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center', marginTop: 40, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 12 },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14 },
  body: { fontFamily: 'Inter_500Medium', fontSize: 12.5 },
  when: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  dot: { width: 9, height: 9, borderRadius: 5 },
});

export default function NotificationsGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="bell" title={t('plat.notifications')} reason={t('gate.reason.account')}>
      <NotificationsScreen />
    </RequireAuth>
  );
}
