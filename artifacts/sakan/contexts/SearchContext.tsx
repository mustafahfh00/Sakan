/**
 * SEARCH CONTEXT — the current housing search and roommate search, shared by every screen.
 *
 * Why a context (and not the profile)? A search is temporary: today 500,000 IQD near AUIS, tomorrow
 * another area. Keeping it here means:
 *   - the results keep their criteria when you open a listing and come back,
 *   - signing in half-way doesn't lose the search (it lives above the login screens),
 *   - nothing is ever written to the profile.
 * The last search is also remembered on this device (AsyncStorage), so Home can offer
 * "Continue your last search".
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { HousingCriteria, RecommendCriteria, RoommateCriteria, SearchMode } from '@/utils/search';

const STORAGE_KEY = 'sakan_last_search_v1';

type SearchState = {
  housing: HousingCriteria;
  housingMode: SearchMode;
  roommate: RoommateCriteria;
  roommateMode: SearchMode;
  /** Answers to "Homes picked for you" (null = not answered yet). */
  recommend: RecommendCriteria | null;
};

type SearchContextValue = SearchState & {
  /** Replace the housing search (mode 'guided' after the questions, 'browse' for "show everything"). */
  setHousing: (criteria: HousingCriteria, mode?: SearchMode) => void;
  setRoommate: (criteria: RoommateCriteria, mode?: SearchMode) => void;
  setRecommend: (answers: RecommendCriteria | null) => void;
  /** Forget the search and go back to the guided start. */
  resetHousing: () => void;
  resetRoommate: () => void;
};

const EMPTY: SearchState = { housing: {}, housingMode: 'none', roommate: {}, roommateMode: 'none', recommend: null };

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SearchState>(EMPTY);
  const [loaded, setLoaded] = useState(false);

  // Restore the last search saved on this device.
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (!cancelled && saved) setState({ ...EMPTY, ...(JSON.parse(saved) as Partial<SearchState>) });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Save every change (only after the first load, so we don't overwrite it with the empty state).
  useEffect(() => {
    if (loaded) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => undefined);
  }, [state, loaded]);

  const setHousing = useCallback(
    (criteria: HousingCriteria, mode: SearchMode = 'guided') => setState((s) => ({ ...s, housing: criteria, housingMode: mode })),
    [],
  );
  const setRoommate = useCallback(
    (criteria: RoommateCriteria, mode: SearchMode = 'guided') => setState((s) => ({ ...s, roommate: criteria, roommateMode: mode })),
    [],
  );
  const setRecommend = useCallback((answers: RecommendCriteria | null) => setState((s) => ({ ...s, recommend: answers })), []);
  const resetHousing = useCallback(() => setState((s) => ({ ...s, housing: {}, housingMode: 'none' })), []);
  const resetRoommate = useCallback(() => setState((s) => ({ ...s, roommate: {}, roommateMode: 'none' })), []);

  const value = useMemo<SearchContextValue>(
    () => ({ ...state, setHousing, setRoommate, setRecommend, resetHousing, resetRoommate }),
    [state, setHousing, setRoommate, setRecommend, resetHousing, resetRoommate],
  );
  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>;
}

export function useSearch() {
  const context = useContext(SearchContext);
  if (!context) throw new Error('useSearch must be used within SearchProvider.');
  return context;
}
