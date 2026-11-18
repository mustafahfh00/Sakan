/**
 * SEARCH CRITERIA — what the student is looking for RIGHT NOW.
 *
 * These are deliberately separate from the profile: a search never changes the profile, and the
 * profile is only offered as a shortcut ("Use my usual budget"). The guided flows
 * (components/HousingWizard.tsx, RoommateWizard.tsx) fill these in; the Find Apartment and Find Roommate
 * tabs turn them into API parameters. The Home feed does not use them at all.
 */
import type {
  Amenity,
  Currency,
  Furnished,
  GetRecommendedListingsParams,
  GetRoommateParams,
  ListingType,
  PreviewRoommatesParams,
  SearchListingsParams,
  SearchListingsSort,
} from '@workspace/api-client-react';
import type { TFunction } from 'i18next';
import { formatRent } from '@/utils/listings';

export type HousingCriteria = {
  type?: ListingType;
  where?: 'any' | 'neighborhood' | 'university';
  neighborhoodId?: number;
  universityId?: number;
  maxDistanceKm?: number;
  currency?: Currency;
  minRent?: number;
  maxRent?: number;
  minBedrooms?: number;
  minOccupants?: number;
  furnished?: Furnished;
  availableBy?: string; // YYYY-MM-DD
  amenities?: Amenity[];
  forGender?: 'male' | 'female';
  q?: string;
  sort?: SearchListingsSort;
};

export type RoommateSituationChoice = 'have_place' | 'need_place' | 'flexible';

export type RoommateCriteria = {
  situation?: RoommateSituationChoice;
  budgetMin?: number;
  budgetMax?: number;
  where?: 'any' | 'areas' | 'university';
  areaIds?: number[];
  universityId?: number; // only used for guest counts; signed-in students use their own university
  sleepSchedule?: 'early' | 'late';
  minCleanliness?: number;
  smoking?: 'no' | 'outside';
  guests?: 'rarely' | 'sometimes';
  quietStudy?: boolean;
  noPets?: boolean;
};

/** 'none' = no search yet (show the guided start), 'guided' = answered the questions, 'browse' = show everything. */
export type SearchMode = 'none' | 'guided' | 'browse';

// ---------------------------------------------------------------- housing → GET /api/listings

/** The query parameters for GET /api/listings. `myUniversityId` only adds the distance to each card. */
export function housingParams(c: HousingCriteria, myUniversityId?: number | null): SearchListingsParams {
  const nearUniversity = c.where === 'university' && c.universityId != null;
  const universityId = nearUniversity ? c.universityId : myUniversityId ?? undefined;
  const hasPrice = c.minRent != null || c.maxRent != null;
  return {
    q: c.q || undefined,
    type: c.type,
    neighborhoodId: c.where === 'neighborhood' ? c.neighborhoodId : undefined,
    universityId,
    maxDistanceKm: nearUniversity ? c.maxDistanceKm : undefined,
    currency: hasPrice ? c.currency ?? 'IQD' : undefined,
    minRent: c.minRent,
    maxRent: c.maxRent,
    minBedrooms: c.minBedrooms,
    minOccupants: c.minOccupants,
    furnished: c.furnished,
    availableBy: c.availableBy,
    amenities: c.amenities?.length ? c.amenities : undefined,
    forGender: c.forGender,
    // Sorting by distance needs a university; fall back to newest.
    sort: c.sort === 'distance' && universityId == null ? 'newest' : c.sort ?? (nearUniversity ? 'distance' : 'newest'),
  };
}

export type CriteriaChip = { key: string; label: string; step: number; remove: Partial<Record<keyof HousingCriteria, undefined>> };

type Lookup = { neighborhoodName: (id: number) => string | undefined; universityName: (id: number) => string | undefined };

/** Short, readable chips for the criteria bar on the results screen ("Private room", "Near AUIS · 2 km"...). */
export function housingChips(c: HousingCriteria, t: TFunction, lookup: Lookup): CriteriaChip[] {
  const chips: CriteriaChip[] = [];
  if (c.type) chips.push({ key: 'type', label: t(`listings.type.${c.type}`), step: 1, remove: { type: undefined } });
  if (c.where === 'neighborhood' && c.neighborhoodId != null) {
    chips.push({
      key: 'where', label: lookup.neighborhoodName(c.neighborhoodId) ?? t('find.home.inArea'), step: 2,
      remove: { where: undefined, neighborhoodId: undefined },
    });
  }
  if (c.where === 'university' && c.universityId != null) {
    const name = lookup.universityName(c.universityId) ?? t('find.home.university');
    chips.push({
      key: 'where',
      label: c.maxDistanceKm ? t('find.chip.nearWithin', { name, km: c.maxDistanceKm }) : t('find.chip.near', { name }),
      step: 2,
      remove: { where: undefined, universityId: undefined, maxDistanceKm: undefined },
    });
  }
  if (c.minRent != null || c.maxRent != null) {
    const currency = c.currency ?? 'IQD';
    const label =
      c.minRent != null && c.maxRent != null
        ? `${formatRent(c.minRent, currency)} – ${formatRent(c.maxRent, currency)}`
        : c.maxRent != null
          ? t('find.chip.upTo', { amount: formatRent(c.maxRent, currency) })
          : t('find.chip.from', { amount: formatRent(c.minRent!, currency) });
    chips.push({ key: 'budget', label, step: 3, remove: { minRent: undefined, maxRent: undefined, currency: undefined } });
  }
  if (c.minBedrooms != null) {
    chips.push({ key: 'bedrooms', label: t('find.chip.bedrooms', { count: c.minBedrooms }), step: 4, remove: { minBedrooms: undefined } });
  }
  if (c.minOccupants != null) {
    chips.push({ key: 'people', label: t('find.chip.people', { count: c.minOccupants }), step: 4, remove: { minOccupants: undefined } });
  }
  if (c.furnished) {
    chips.push({ key: 'furnished', label: t(`listings.furnished.${c.furnished}`), step: 5, remove: { furnished: undefined } });
  }
  if (c.availableBy) {
    chips.push({ key: 'moveIn', label: t('find.chip.moveIn', { date: c.availableBy }), step: 5, remove: { availableBy: undefined } });
  }
  for (const amenity of c.amenities ?? []) {
    chips.push({
      key: `amenity-${amenity}`, label: t(`listings.amenity.${amenity}`), step: 5,
      // Removing one amenity is handled by the caller (see removeChip), the rest stay.
      remove: {},
    });
  }
  if (c.forGender) chips.push({ key: 'gender', label: t('find.chip.openToMe'), step: 5, remove: { forGender: undefined } });
  if (c.q) chips.push({ key: 'q', label: `“${c.q}”`, step: 0, remove: { q: undefined } });
  return chips;
}

/** Criteria without one chip (amenity chips remove just that amenity). */
export function removeChip(c: HousingCriteria, chip: CriteriaChip): HousingCriteria {
  if (chip.key.startsWith('amenity-')) {
    const amenity = chip.key.slice('amenity-'.length);
    return { ...c, amenities: (c.amenities ?? []).filter((a) => a !== amenity) };
  }
  return { ...c, ...chip.remove };
}

// ---------------------------------------------------------------- roommates → GET /api/roommates

/** The query parameters for GET /api/roommates and GET /api/roommates/{id} (the same criteria for both). */
export function roommateParams(c: RoommateCriteria): GetRoommateParams & { situation?: 'have_place' | 'need_place' } {
  return {
    // "I have a place" → look for people who need one. "Find a place together" → others who need one too.
    situation: c.situation === 'have_place' || c.situation === 'need_place' ? 'need_place' : undefined,
    mySituation: c.situation === 'flexible' ? undefined : c.situation,
    budgetMin: c.budgetMin,
    budgetMax: c.budgetMax,
    areaIds: c.where === 'areas' && c.areaIds?.length ? c.areaIds : undefined,
    sameUniversity: c.where === 'university' ? true : undefined,
    sleepSchedule: c.sleepSchedule,
    minCleanliness: c.minCleanliness,
    smoking: c.smoking,
    guests: c.guests,
    quietStudy: c.quietStudy || undefined,
    noPets: c.noPets || undefined,
  };
}

/** The query parameters for the public counts (GET /api/roommates/preview) — the same criteria, so the count matches the results. */
export function roommatePreviewParams(c: RoommateCriteria, myUniversityId?: number | null): PreviewRoommatesParams {
  const params = roommateParams(c);
  return {
    situation: params.situation,
    budgetMin: c.budgetMin,
    budgetMax: c.budgetMax,
    areaIds: params.areaIds,
    universityId: c.where === 'university' ? c.universityId ?? myUniversityId ?? undefined : undefined,
    sleepSchedule: c.sleepSchedule,
    minCleanliness: c.minCleanliness,
    smoking: c.smoking,
    guests: c.guests,
    noPets: c.noPets || undefined,
  };
}

export type RoommateChip = { key: string; label: string; step: number; remove: Partial<Record<keyof RoommateCriteria, undefined>> };

export function roommateChips(c: RoommateCriteria, t: TFunction, lookup: Lookup): RoommateChip[] {
  const chips: RoommateChip[] = [];
  if (c.situation) chips.push({ key: 'situation', label: t(`find.roommate.chip.${c.situation}`), step: 1, remove: { situation: undefined } });
  if (c.budgetMin != null || c.budgetMax != null) {
    const label =
      c.budgetMin != null && c.budgetMax != null
        ? `${formatRent(c.budgetMin, 'IQD')} – ${formatRent(c.budgetMax, 'IQD')}`
        : c.budgetMax != null
          ? t('find.chip.upTo', { amount: formatRent(c.budgetMax, 'IQD') })
          : t('find.chip.from', { amount: formatRent(c.budgetMin!, 'IQD') });
    chips.push({ key: 'budget', label, step: 2, remove: { budgetMin: undefined, budgetMax: undefined } });
  }
  if (c.where === 'areas' && c.areaIds?.length) {
    const names = c.areaIds.map((id) => lookup.neighborhoodName(id)).filter(Boolean) as string[];
    const label = names.length > 2 ? t('find.roommate.chip.areas', { count: names.length }) : names.join(', ');
    chips.push({ key: 'where', label, step: 3, remove: { where: undefined, areaIds: undefined } });
  }
  if (c.where === 'university') {
    chips.push({ key: 'where', label: t('find.roommate.chip.myUniversity'), step: 3, remove: { where: undefined, universityId: undefined } });
  }
  if (c.smoking) chips.push({ key: 'smoking', label: t(`find.roommate.smoking.${c.smoking}`), step: 4, remove: { smoking: undefined } });
  if (c.sleepSchedule) chips.push({ key: 'sleep', label: t(`find.roommate.sleep.${c.sleepSchedule}`), step: 4, remove: { sleepSchedule: undefined } });
  if (c.minCleanliness) {
    chips.push({ key: 'clean', label: t('find.roommate.chip.tidy', { level: c.minCleanliness }), step: 4, remove: { minCleanliness: undefined } });
  }
  if (c.guests) chips.push({ key: 'guests', label: t(`find.roommate.guests.${c.guests}`), step: 5, remove: { guests: undefined } });
  if (c.quietStudy) chips.push({ key: 'quiet', label: t('find.roommate.quiet'), step: 5, remove: { quietStudy: undefined } });
  if (c.noPets) chips.push({ key: 'pets', label: t('find.roommate.noPets'), step: 5, remove: { noPets: undefined } });
  return chips;
}

// ---------------------------------------------------------------- "Homes picked for you"

/** The answers to the recommendation questions (components/RecommendWizard.tsx). Never saved to the profile. */
export type RecommendCriteria = {
  budgetMin?: number; // per person, IQD
  budgetMax?: number;
  areaIds?: number[]; // empty / missing = anywhere
  universityId?: number | null; // null = distance doesn't matter
  groupSize?: number;
  type?: ListingType;
};

/** GET /api/listings/recommended with ONLY these answers (basedOn=answers). */
export function recommendParams(c: RecommendCriteria, limit = 10): GetRecommendedListingsParams {
  return {
    basedOn: 'answers',
    budgetMin: c.budgetMin,
    budgetMax: c.budgetMax,
    areaIds: c.areaIds?.length ? c.areaIds : undefined,
    universityId: c.universityId ?? undefined,
    groupSize: c.groupSize,
    type: c.type,
    limit,
  };
}

export type RecommendChip = { key: string; label: string; step: number };

/** The answers as short chips ("Up to 350,000 IQD", "Goizha", "Near AUIS", "2 people · Apartment"). */
export function recommendChips(c: RecommendCriteria, t: TFunction, lookup: Lookup): RecommendChip[] {
  const chips: RecommendChip[] = [];
  if (c.budgetMin != null || c.budgetMax != null) {
    const label =
      c.budgetMin != null && c.budgetMax != null
        ? `${formatRent(c.budgetMin, 'IQD')} – ${formatRent(c.budgetMax, 'IQD')}`
        : c.budgetMax != null
          ? t('find.chip.upTo', { amount: formatRent(c.budgetMax, 'IQD') })
          : t('find.chip.from', { amount: formatRent(c.budgetMin!, 'IQD') });
    chips.push({ key: 'budget', label, step: 1 });
  }
  if (c.areaIds?.length) {
    const names = c.areaIds.map((id) => lookup.neighborhoodName(id)).filter(Boolean) as string[];
    chips.push({ key: 'areas', label: names.length > 2 ? t('find.roommate.chip.areas', { count: names.length }) : names.join(', '), step: 2 });
  }
  if (c.universityId != null) {
    chips.push({ key: 'university', label: t('find.chip.near', { name: lookup.universityName(c.universityId) ?? '' }), step: 3 });
  }
  if (c.groupSize && c.groupSize > 1) chips.push({ key: 'people', label: t('find.chip.people', { count: c.groupSize }), step: 4 });
  if (c.type) chips.push({ key: 'type', label: t(`listings.type.${c.type}`), step: 4 });
  return chips;
}

// ---------------------------------------------------------------- dates

/** Today + `days`, as YYYY-MM-DD (for "move in within a month"). */
export function dateInDays(days: number): string {
  const date = new Date(Date.now() + days * 86_400_000);
  return date.toISOString().slice(0, 10);
}
