import { useMemo } from 'react';
import {
  getGetNeighborhoodsQueryKey,
  getGetUniversitiesQueryKey,
  useGetNeighborhoods,
  useGetUniversities,
} from '@workspace/api-client-react';

/** Neighborhood / university id → name, for the search summary chips ("Goizha", "Near AUIS"). */
export function usePlaceNames() {
  const neighborhoods = useGetNeighborhoods({ query: { queryKey: getGetNeighborhoodsQueryKey(), staleTime: 60 * 60_000 } });
  const universities = useGetUniversities({ query: { queryKey: getGetUniversitiesQueryKey(), staleTime: 60 * 60_000 } });
  return useMemo(
    () => ({
      neighborhoodName: (id: number) => neighborhoods.data?.find((n) => n.id === id)?.nameEn,
      universityName: (id: number) => universities.data?.find((u) => u.id === id)?.shortName,
      universities: universities.data ?? [],
      neighborhoods: neighborhoods.data ?? [],
    }),
    [neighborhoods.data, universities.data],
  );
}
