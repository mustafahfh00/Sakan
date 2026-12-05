import { getGetRentalCountsQueryKey, useGetRentalCounts } from '@workspace/api-client-react';
import { useAuth } from '@/contexts/AuthContext';

/** How many rental steps wait for ME (answer a viewing, sign a contract, confirm a payment...). 0 for guests. */
export function useRentalCounts(): number {
  const { token } = useAuth();
  const counts = useGetRentalCounts({
    query: { queryKey: getGetRentalCountsQueryKey(), refetchInterval: 30_000, enabled: Boolean(token) },
  });
  return token ? counts.data?.total ?? 0 : 0;
}
