import { getGetUnreadNotificationCountQueryKey, useGetUnreadNotificationCount } from '@workspace/api-client-react';
import { useAuth } from '@/contexts/AuthContext';

/** Unread notifications (GET /api/notifications/unread-count), refreshed every 20 seconds. Always 0 for guests. */
export function useNotificationCount(): number {
  const { token } = useAuth();
  const count = useGetUnreadNotificationCount({
    query: { queryKey: getGetUnreadNotificationCountQueryKey(), refetchInterval: 20_000, enabled: Boolean(token) },
  });
  return token ? count.data?.count ?? 0 : 0;
}
