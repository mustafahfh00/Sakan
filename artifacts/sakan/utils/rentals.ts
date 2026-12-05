import type { QueryClient } from '@tanstack/react-query';

// After any rental action, reload everything that could have changed (rentals, chats, listing status, badges).
const PREFIXES = ['/api/viewings', '/api/applications', '/api/contracts', '/api/payments', '/api/reviews', '/api/me/rental-counts', '/api/conversations', '/api/me/unread-count', '/api/listings', '/api/me/listings', '/api/users'];

export function invalidateRentalQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey[0];
      return typeof key === 'string' && PREFIXES.some((prefix) => key.startsWith(prefix));
    },
  });
}

// "12 Sep 2026, 17:00" in the viewer's own time zone.
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

export function formatDate(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
