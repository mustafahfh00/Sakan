// Shared listing helpers: the option lists used in forms and filters, and small formatting functions.
import type { QueryClient } from '@tanstack/react-query';
import type { Currency } from '@workspace/api-client-react';

/** After this many days without confirmation a listing is flagged as possibly outdated. */
export const STALE_AFTER_DAYS = 30;

// The choices shown as chips in the listing form and filters (must match the server's allowed values).
export const LISTING_TYPES =['apartment', 'private_room', 'shared_room'] as const;
export const FURNISHED_OPTIONS = ['yes', 'partial', 'no'] as const;
export const GENDER_PREFERENCES = ['any', 'female', 'male'] as const;
export const BILLS = ['water', 'electricity', 'generator', 'internet', 'gas'] as const;
export const AMENITIES = [
  'AC',
  'heating',
  'washing_machine',
  'kitchen',
  'balcony',
  'parking',
  'elevator',
  'security',
  'internet',
] as const;

// 350000, 'IQD' → "350,000 IQD"   ·   400, 'USD' → "$400"
export function formatRent(amount: number, currency: Currency): string {
  const value = amount.toLocaleString('en-US');
  return currency === 'USD' ? `$${value}` : `${value} IQD`;
}

// How many days ago a date was (86,400,000 ms = 1 day). Used for the "maybe outdated" badge.
export function daysSince(isoDate: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 86_400_000));
}

/** Refetch every listing query (search, details, "my listings") after a change. */
export function invalidateListingQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey[0];
      return typeof key === 'string' && (key.startsWith('/api/listings') || key === '/api/me/listings');
    },
  });
}
