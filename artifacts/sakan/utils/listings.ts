import type { QueryClient } from '@tanstack/react-query';
import type { Currency } from '@workspace/api-client-react';

/** After this many days without confirmation a listing is flagged as possibly outdated. */
export const STALE_AFTER_DAYS = 30;

export const LISTING_TYPES = ['apartment', 'private_room', 'shared_room'] as const;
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

export function formatRent(amount: number, currency: Currency): string {
  const value = amount.toLocaleString('en-US');
  return currency === 'USD' ? `$${value}` : `${value} IQD`;
}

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
