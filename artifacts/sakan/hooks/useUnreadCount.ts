import { getGetUnreadCountQueryKey, useGetUnreadCount } from '@workspace/api-client-react';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Unread messages across all conversations (GET /api/me/unread-count), refreshed every 30 seconds.
 * Always 0 for guests (nothing is requested). Used by the header's Messages icon and the menu.
 */
export function useUnreadCount(): number {
  const { token } = useAuth();
  const unread = useGetUnreadCount({
    query: { queryKey: getGetUnreadCountQueryKey(), refetchInterval: 30_000, enabled: Boolean(token) },
  });
  return token ? unread.data?.count ?? 0 : 0;
}
