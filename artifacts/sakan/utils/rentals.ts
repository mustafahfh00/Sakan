import type { QueryClient } from '@tanstack/react-query';
import { dateTimeLabel } from '@/utils/baghdad';

// After any rental action, reload everything that could have changed (rentals, chats, listing status, badges).
const PREFIXES = ['/api/viewings', '/api/applications', '/api/contracts', '/api/payments', '/api/reviews', '/api/me/rental-counts', '/api/conversations', '/api/me/unread-count', '/api/listings', '/api/me/listings', '/api/users', '/api/offers', '/api/notifications', '/api/activity', '/api/me/dashboard', '/api/movein', '/api/maintenance', '/api/favorites'];

export function invalidateRentalQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey[0];
      return typeof key === 'string' && PREFIXES.some((prefix) => key.startsWith(prefix));
    },
  });
}

// "Mon 14 Dec · 17:00" in Baghdad time (the time zone of Sulaimani), whatever the phone's own setting.
export function formatDateTime(iso: string): string {
  return dateTimeLabel(iso);
}

export function formatDate(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// "5 min ago", "3 h ago", "2 d ago"
export function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} d ago`;
}
