import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetListingQueryKey,
  getGetListingReviewsQueryKey,
  getGetUniversitiesQueryKey,
  resolveApiUrl,
  useGetListingReviews,
  getGetFavoritesQueryKey,
  getGetViewingChecklistQueryKey,
  getGetApplicationsQueryKey,
  useGetApplications,
  useGetFavorites,
  useGetViewingChecklist,
  useSaveListing,
  useUnsaveListing,
  useSaveViewingChecklist,
  useGetUserTrust,
  getGetUserTrustQueryKey,
  useGetUniversities,
  useConfirmListing,
  useDeleteListing,
  useGetListing,
  useUpdateListing,
  type ListingDetail,
  type ListingUpdateStatus,
} from '@workspace/api-client-react';
import { useAuthPrompt } from '@/components/AuthGate';
import { Hint } from '@/components/RentalUI';
import { LeafletMap, type MapMarker } from '@/components/LeafletMap';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ApplySheet, ViewingSheet } from '@/components/RentalSheets';
import { ReportSheet } from '@/components/ReportSheet';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { useOpenChat } from '@/hooks/useOpenChat';
import { confirmAction, notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';
import { STALE_AFTER_DAYS, daysSince, formatRent, invalidateListingQueries } from '@/utils/listings';

/**
 * LISTING DETAILS SCREEN (/listings/<id>): photos, rent, facts, bills, amenities, description,
 * map (exact pin or approximate area), owner, and buttons:
 *   - not mine → "Message owner", "Report" (guests are asked to make an account first, then come back here)
 *   - mine → OwnerActions: edit, confirm still available, mark rented, hide, delete
 * Shows a warning banner if the listing wasn't confirmed for 30+ days.
 */
export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const colors = useColors();
  const listing = useGetListing(id, { query: { queryKey: getGetListingQueryKey(id), retry: false } });

  return (
    <>
      <Stack.Screen options={{ title: listing.data?.neighborhood.nameEn ?? '' }} />
      {listing.isLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : listing.isError || !listing.data ? (
        <View style={styles.centered}>
          <Feather name="slash" size={26} color={colors.mutedForeground} />
          <Text style={[styles.centeredText, { color: colors.foreground }]}>
            {getErrorMessage(listing.error, t('listings.detail.notFound'))}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()}>
            <Text style={[styles.link, { color: colors.primary }]}>Back</Text>
          </Pressable>
        </View>
      ) : (
        <ListingView listing={listing.data} />
      )}
    </>
  );
}

// The actual page content, once the listing is loaded.
function ListingView({ listing }: { listing: ListingDetail }) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [photoIndex, setPhotoIndex] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [sheet, setSheet] = useState<'viewing' | 'apply' | null>(null);
  const trust = useGetUserTrust(listing.owner.id, { query: { queryKey: getGetUserTrustQueryKey(listing.owner.id) } });
  const reviews = useGetListingReviews(listing.id, { query: { queryKey: getGetListingReviewsQueryKey(listing.id) } });
  const confirmedDays = daysSince(listing.lastConfirmedAt);
  const queryClient = useQueryClient();
  const { user: me } = useAuth();
  const isStudent = Boolean(me) && me?.role !== 'owner' && me?.role !== 'admin';
  const favorites = useGetFavorites({ query: { queryKey: getGetFavoritesQueryKey(), enabled: isStudent } });
  const saved = Boolean(favorites.data?.some((f) => f.id === listing.id));
  const save = useSaveListing();
  const unsave = useUnsaveListing();
  const myApps = useGetApplications({ listingId: listing.id }, { query: { queryKey: getGetApplicationsQueryKey({ listingId: listing.id }), enabled: isStudent } });
  const myApp = myApps.data?.find((a) => ['submitted', 'under_review', 'clarification_requested', 'offer_received', 'converted'].includes(a.status));
  const chat = useOpenChat();
  const { user } = useAuth();
  // Guests can read the whole listing; contacting or reporting asks them to make an account first.
  const auth = useAuthPrompt();
  const toggleSaved = () =>
    auth.require(t('gate.reason.contactOwner'), () => {
      const op = saved ? unsave.mutateAsync({ listingId: listing.id }) : save.mutateAsync({ listingId: listing.id });
      void op.then(() => queryClient.invalidateQueries({ queryKey: getGetFavoritesQueryKey() }));
    });
  const universities = useGetUniversities({ query: { queryKey: getGetUniversitiesQueryKey(), staleTime: 60 * 60_000 } });
  const university = universities.data?.find((u) => u.id === user?.universityId);
  const markers = useMemo<MapMarker[]>(
    () => [
      { id: 'listing', lat: listing.location.lat, lng: listing.location.lng, title: listing.title, approximate: listing.location.approximate },
      ...(university ? [{ id: 'university', lat: university.lat, lng: university.lng, title: university.shortName, kind: 'university' as const }] : []),
    ],
    [listing.location.lat, listing.location.lng, listing.location.approximate, listing.title, university],
  );

  // "Open in maps": opens Google Maps at the listing's position (for directions).
  const openMap = () =>
    void Linking.openURL(
      `https://www.google.com/maps/search/?api=1&query=${listing.location.lat},${listing.location.lng}`,
    );

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
      {listing.photos.length ? (
        <View>
          <FlatList
            data={listing.photos}
            keyExtractor={(photo) => String(photo.id)}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(event) => setPhotoIndex(Math.round(event.nativeEvent.contentOffset.x / width))}
            renderItem={({ item }) => (
              <Image
                source={{ uri: resolveApiUrl(item.url) }}
                style={{ width, height: width * 0.68 }}
                contentFit="cover"
                transition={150}
                accessibilityLabel={listing.title}
              />
            )}
          />
          {listing.photos.length > 1 ? (
            <View style={[styles.photoCounter, { backgroundColor: '#0009' }]}>
              <Text style={styles.photoCounterText}>
                {photoIndex + 1} / {listing.photos.length}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={[styles.noPhoto, { height: width * 0.5, backgroundColor: colors.secondary }]}>
          <Feather name="home" size={42} color={colors.mutedForeground} />
        </View>
      )}

      <View style={styles.content}>
        {confirmedDays > STALE_AFTER_DAYS ? (
          <Banner icon="alert-triangle" tone="warning" text={t('listings.staleWarning', { count: confirmedDays })} />
        ) : null}
        {listing.status !== 'active' ? (
          <Banner icon="info" tone="info" text={t(`listings.status.${listing.status}`)} />
        ) : null}

        <View style={styles.titleBlock}>
          <View style={styles.row}>
            <Text style={[styles.type, { color: colors.primary, flex: 1 }]}>{t(`listings.type.${listing.type}`).toUpperCase()}</Text>
            {!listing.isMine && me?.role !== 'owner' ? (
              <Pressable testID="save-listing" accessibilityRole="button" accessibilityState={{ selected: saved }} accessibilityLabel={saved ? t('plat.unsave') : t('plat.save')} onPress={toggleSaved} hitSlop={8} style={styles.saveBtn}>
                <Feather name={saved ? 'check-circle' : 'bookmark'} size={16} color={colors.primary} />
                <Text style={[styles.link, { color: colors.primary }]}>{saved ? t('plat.saved') : t('plat.save')}</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>{listing.title}</Text>
          <View style={styles.priceRow}>
            <Text style={[styles.price, { color: colors.foreground }]}>{formatRent(listing.rentAmount, listing.currency)}</Text>
            <Text style={[styles.perMonth, { color: colors.mutedForeground }]}>{t('listings.perMonth')}</Text>
          </View>
          <Text style={[styles.muted, { color: colors.mutedForeground }]}>
            {[
              confirmedDays === 0 ? t('listings.confirmedToday') : t('listings.confirmedDaysAgo', { count: confirmedDays }),
              t('listings.detail.views', { count: listing.viewCount }),
            ].join(' · ')}
          </Text>
        </View>

        <View style={styles.factsGrid}>
          <Fact icon="grid" text={listing.bedrooms === 0 ? t('listings.studio') : t('listings.bedrooms', { count: listing.bedrooms })} />
          <Fact icon="droplet" text={t('listings.bathrooms', { count: listing.bathrooms })} />
          <Fact icon="users" text={t('listings.occupants', { count: listing.maxOccupants })} />
          <Fact icon="user-check" text={t(`listings.gender.${listing.genderPreference}`)} />
          <Fact icon="package" text={t(`listings.furnished.${listing.furnished}`)} />
          <Fact icon="calendar" text={t('listings.availableFrom', { date: listing.availableFrom })} />
          {listing.floor != null ? <Fact icon="layers" text={`${t('listings.detail.floor')} ${listing.floor}`} /> : null}
          <Fact
            icon="credit-card"
            text={
              listing.deposit
                ? `${t('listings.detail.deposit')} ${formatRent(listing.deposit, listing.currency)}`
                : t('listings.detail.noDeposit')
            }
          />
        </View>

        <CostBreakdown listing={listing} />

        <Section title={t('listings.detail.about')}>
          <Text style={[styles.body, { color: colors.cardForeground }]}>{listing.description}</Text>
        </Section>

        <Section title={t('listings.detail.bills')}>
          <Tags
            items={listing.billsIncluded.map((bill) => t(`listings.bill.${bill}`))}
            empty={t('listings.detail.noBills')}
          />
        </Section>

        {listing.rules || listing.minRentalMonths || listing.internetAvailable != null ? (
          <Section title={t('plat.listing.houseInfo')}>
            <Hint text={t('plat.listing.ownerStated')} />
            {listing.minRentalMonths ? <Text style={[styles.body, { color: colors.cardForeground }]}>{t('plat.apply.minStay', { count: listing.minRentalMonths })}</Text> : null}
            {listing.internetAvailable != null ? <Text style={[styles.body, { color: colors.cardForeground }]}>{listing.internetAvailable ? t('plat.listing.internetYes') : t('plat.listing.internetNo')}</Text> : null}
            {listing.rules ? <Text style={[styles.body, { color: colors.cardForeground }]}>{listing.rules}</Text> : null}
          </Section>
        ) : null}

        {isStudent ? <ViewingNotes listingId={listing.id} /> : null}

        {listing.amenities.length ? (
          <Section title={t('listings.detail.amenities')}>
            <Tags items={listing.amenities.map((amenity) => t(`listings.amenity.${amenity}`))} />
          </Section>
        ) : null}

        <Section title={t('rental.contract.reviews')}>
          {reviews.data?.count ? (
            <>
              <Text testID="listing-rating" style={[styles.cardTitle, { color: colors.foreground }]}>
                {t('rental.contract.average', { avg: reviews.data.average, count: reviews.data.count })}
              </Text>
              {reviews.data.items.map((review) => (
                <View key={review.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.cardTitle, { color: colors.cardForeground }]}>{'★'.repeat(review.rating)} · {review.author.fullName}</Text>
                  {review.comment ? <Text style={[styles.cardText, { color: colors.cardForeground }]}>{review.comment}</Text> : null}
                </View>
              ))}
            </>
          ) : (
            <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('rental.contract.noReviews')}</Text>
          )}
        </Section>

        <Section title={t('listings.detail.location')}>
          <LeafletMap markers={markers} height={220} />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.row}>
              <Feather name="map-pin" size={16} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.cardForeground }]}>
                {listing.neighborhood.nameEn} · {listing.addressText}
              </Text>
            </View>
            {listing.distanceKm != null ? (
              <View style={styles.row}>
                <Feather name="navigation" size={16} color={colors.primary} />
                <Text style={[styles.cardText, { color: colors.cardForeground }]}>
                  {t('listings.distance', { km: listing.distanceKm })}
                </Text>
              </View>
            ) : null}
            <Text style={[styles.muted, { color: colors.mutedForeground }]}>
              {listing.location.approximate ? t('listings.detail.approximate') : t('listings.detail.exact')}
            </Text>
            <Pressable testID="open-map" accessibilityRole="link" onPress={openMap} style={styles.inlineAction}>
              <Feather name="external-link" size={14} color={colors.primary} />
              <Text style={[styles.link, { color: colors.primary }]}>{t('listings.detail.openMap')}</Text>
            </Pressable>
          </View>
        </Section>

        {listing.isMine ? (
          <OwnerActions listing={listing} />
        ) : (
          <Section title={t('listings.detail.owner')}>
            <View style={[styles.card, styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.avatar, { backgroundColor: colors.secondary }]}>
                <Feather name="user" size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.cardTitle, { color: colors.cardForeground }]}>{listing.owner.fullName}</Text>
                {trust.data ? (
                  <Text testID="owner-trust" style={[styles.muted, { color: trust.data.verified ? '#2F7D5B' : colors.mutedForeground }]}>
                    {trust.data.verified ? `✔ ${t('verify.badge')}` : t('verify.notVerified')}
                    {trust.data.reviewAverage ? ` · ${trust.data.reviewAverage} ★ (${trust.data.reviewCount})` : ''}
                    {` · ${t('verify.trust', { rentals: trust.data.rentalsCompleted, date: new Date(trust.data.memberSince).getFullYear() })}`}
                  </Text>
                ) : null}
                <Text style={[styles.muted, { color: colors.mutedForeground }]}>
                  {listing.owner.phone ?? (auth.isGuest ? t('listings.detail.guestContact') : t('listings.detail.noPhone'))}
                </Text>
              </View>
              {listing.owner.phone ? (
                <Pressable
                  testID="call-owner"
                  accessibilityRole="button"
                  onPress={() => void Linking.openURL(`tel:${listing.owner.phone!.replace(/\s/g, '')}`)}
                  style={[styles.callButton, { backgroundColor: colors.primary }]}
                >
                  <Feather name="phone" size={15} color={colors.primaryForeground} />
                  <Text style={[styles.callText, { color: colors.primaryForeground }]}>{t('listings.detail.call')}</Text>
                </Pressable>
              ) : null}
            </View>
            <PrimaryButton
              testID="message-owner"
              title={t('listings.detail.message')}
              icon="message-circle"
              loading={chat.isOpening}
              onPress={() => auth.require(t('gate.reason.contactOwner'), () => void chat.open(listing.owner.id, listing.id))}
            />
            {listing.status === 'active' && user?.role !== 'owner' && user?.role !== 'admin' ? (
              myApp ? (
                <PrimaryButton
                  testID="view-application"
                  title={t(`plat.stage.${myApp.status === 'offer_received' ? 'offer' : myApp.status === 'converted' ? 'rental' : 'application'}`)}
                  icon="file-text"
                  onPress={() => router.push(myApp.status === 'converted' && myApp.contractId ? `/contracts/${myApp.contractId}` : `/applications/${myApp.id}`)}
                />
              ) : (
                <>
                  <PrimaryButton testID="request-viewing" title={t('rental.viewing.button')} icon="calendar" onPress={() => auth.require(t('gate.reason.contactOwner'), () => setSheet('viewing'))} />
                  <PrimaryButton testID="apply-to-rent" title={t('rental.apply.button')} icon="key" onPress={() => auth.require(t('gate.reason.contactOwner'), () => setSheet('apply'))} />
                </>
              )
            ) : null}
            {chat.error ? <Text style={[styles.muted, { color: colors.destructive }]}>{getErrorMessage(chat.error, '')}</Text> : null}
            <Pressable testID="report-listing" accessibilityRole="button" onPress={() => auth.require(t('gate.reason.report'), () => setReporting(true))} style={styles.reportLink}>
              <Feather name="flag" size={13} color={colors.mutedForeground} />
              <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('listings.detail.report')}</Text>
            </Pressable>
          </Section>
        )}
      </View>
      <ViewingSheet listing={listing} visible={sheet === 'viewing'} onClose={() => setSheet(null)} />
      <ApplySheet listing={listing} visible={sheet === 'apply'} onClose={() => setSheet(null)} />
      <ReportSheet target={reporting ? { type: 'listing', id: listing.id } : null} onClose={() => setReporting(false)} />
      {auth.sheet}
    </ScrollView>
  );
}

// What it really costs per month, and the share per person for shared homes.
function CostBreakdown({ listing }: { listing: ListingDetail }) {
  const { t } = useTranslation();
  const colors = useColors();
  const included = listing.billsIncluded.length > 0;
  const utilities = listing.estimatedUtilities ?? 0;
  const monthly = listing.rentAmount + (included ? 0 : utilities);
  const share = listing.maxOccupants > 1 && listing.type === 'apartment' ? Math.ceil(monthly / listing.maxOccupants) : null;
  const row = (label: string, value: string, strong?: boolean) => (
    <View style={styles.costRow}>
      <Text style={[styles.cardText, { color: colors.cardForeground, fontFamily: strong ? 'Inter_700Bold' : 'Inter_500Medium' }]}>{label}</Text>
      <Text style={[styles.cardText, { color: colors.cardForeground, flex: 0, fontFamily: strong ? 'Inter_700Bold' : 'Inter_600SemiBold' }]}>{value}</Text>
    </View>
  );
  return (
    <Section title={t('plat.cost.title')}>
      <View testID="cost-breakdown" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {row(t('plat.cost.rent'), formatRent(listing.rentAmount, listing.currency))}
        {utilities && !included ? row(t('plat.cost.utilities'), `~${formatRent(utilities, listing.currency)}`) : null}
        {included ? row(t('plat.cost.included'), listing.billsIncluded.map((b) => t(`listings.bill.${b}`)).join(', ')) : null}
        {row(t('plat.cost.monthly'), formatRent(monthly, listing.currency), true)}
        {share ? row(t('plat.cost.share', { count: listing.maxOccupants }), formatRent(share, listing.currency)) : null}
        {row(t('plat.cost.deposit'), listing.deposit ? formatRent(listing.deposit, listing.currency) : t('listings.detail.noDeposit'))}
        {row(t('plat.cost.upfront'), formatRent(monthly + (listing.deposit ?? 0), listing.currency), true)}
        <Text style={[styles.muted, { color: colors.mutedForeground }]}>{t('plat.cost.note')}</Text>
      </View>
    </Section>
  );
}

// A private checklist for the student to tick during the visit, plus notes only they can see.
const CHECK_KEYS = ['water', 'electricity', 'doors_windows', 'furniture', 'internet', 'utilities', 'terms'] as const;
function ViewingNotes({ listingId }: { listingId: string }) {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const q = useGetViewingChecklist(listingId, { query: { queryKey: getGetViewingChecklistQueryKey(listingId) } });
  const saveIt = useSaveViewingChecklist();
  const [notes, setNotes] = useState<string | null>(null);
  const checked = q.data?.checked ?? [];
  const text = notes ?? q.data?.notes ?? '';
  const push = (nextChecked: string[], nextNotes: string) =>
    void saveIt.mutateAsync({ listingId, data: { checked: nextChecked, notes: nextNotes.trim() || null } }).then(() => queryClient.invalidateQueries({ queryKey: getGetViewingChecklistQueryKey(listingId) }));
  return (
    <Section title={t('plat.check.title')}>
      <Hint text={t('plat.check.hint')} />
      {CHECK_KEYS.map((key) => (
        <Pressable key={key} testID={`check-${key}`} accessibilityRole="checkbox" accessibilityState={{ checked: checked.includes(key) }} onPress={() => push(checked.includes(key) ? checked.filter((k) => k !== key) : [...checked, key], text)} style={styles.row}>
          <Feather name={checked.includes(key) ? 'check-square' : 'square'} size={20} color={checked.includes(key) ? '#2F7D5B' : colors.mutedForeground} />
          <Text style={[styles.cardText, { color: colors.cardForeground }]}>{t(`plat.check.${key}`)}</Text>
        </Pressable>
      ))}
      <TextInput testID="viewing-notes" multiline value={text} onChangeText={setNotes} onBlur={() => notes !== null && push(checked, notes)} maxLength={2000} placeholder={t('plat.check.notes')} placeholderTextColor={colors.mutedForeground} style={[styles.notes, { borderColor: colors.border, color: colors.cardForeground, backgroundColor: colors.card }]} />
    </Section>
  );
}

// The owner's buttons: Edit, Confirm still available, Mark as rented, Hide/Show, Delete.
function OwnerActions({ listing }: { listing: ListingDetail }) {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const update = useUpdateListing();
  const confirm = useConfirmListing();
  const remove = useDeleteListing();
  const busy = update.isPending || confirm.isPending || remove.isPending;

  // Runs one action, then reloads every listing list so all screens show the change (or shows the error).
  const run = async (action: () => Promise<unknown>, after?: () => void) => {
    setError(null);
    try {
      await action();
      await invalidateListingQueries(queryClient);
      after?.();
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  const setStatus = (status: ListingUpdateStatus) =>
    run(() => update.mutateAsync({ listingId: listing.id, data: { status } }));

  const actions: { key: string; icon: React.ComponentProps<typeof Feather>['name']; label: string; onPress: () => void; danger?: boolean }[] = [
    { key: 'edit', icon: 'edit-2', label: t('listings.manage.edit'), onPress: () => router.push(`/listings/${listing.id}/edit`) },
    {
      key: 'confirm',
      icon: 'check-circle',
      label: listing.status === 'active' ? t('listings.manage.confirm') : t('listings.manage.show'),
      onPress: () =>
        void run(
          () => confirm.mutateAsync({ listingId: listing.id }),
          () => notify(t('listings.manage.confirmed')),
        ),
    },
    ...(listing.status !== 'rented'
      ? [{ key: 'rented', icon: 'key' as const, label: t('listings.manage.markRented'), onPress: () => void setStatus('rented') }]
      : []),
    ...(listing.status !== 'hidden'
      ? [{ key: 'hide', icon: 'eye-off' as const, label: t('listings.manage.hide'), onPress: () => void setStatus('hidden') }]
      : []),
    {
      key: 'delete',
      icon: 'trash-2',
      label: t('listings.manage.delete'),
      danger: true,
      onPress: () =>
        confirmAction({
          title: t('listings.manage.delete'),
          message: t('listings.manage.deleteConfirm'),
          confirmLabel: t('listings.manage.delete'),
          cancelLabel: t('common.cancel'),
          destructive: true,
          onConfirm: () => void run(() => remove.mutateAsync({ listingId: listing.id }), () => router.back()),
        }),
    },
  ];

  return (
    <Section title={t('listings.manage.title')}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, gap: 0, padding: 0 }]}>
        {actions.map((action, index) => (
          <Pressable
            key={action.key}
            testID={`manage-${action.key}`}
            accessibilityRole="button"
            disabled={busy}
            onPress={action.onPress}
            style={[
              styles.actionRow,
              index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              busy && { opacity: 0.5 },
            ]}
          >
            <Feather name={action.icon} size={16} color={action.danger ? colors.destructive : colors.primary} />
            <Text style={[styles.cardTitle, { color: action.danger ? colors.destructive : colors.cardForeground }]}>
              {action.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {busy ? <ActivityIndicator color={colors.primary} /> : null}
      {error ? (
        <Text accessibilityRole="alert" style={[styles.muted, { color: colors.destructive }]}>
          {error}
        </Text>
      ) : null}
    </Section>
  );
}

// Small layout pieces: a titled section, one fact with an icon, a row of tags, a coloured banner.
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {children}
    </View>
  );
}

function Fact({ icon, text }: { icon: React.ComponentProps<typeof Feather>['name']; text: string }) {
  const colors = useColors();
  return (
    <View style={[styles.fact, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Feather name={icon} size={14} color={colors.primary} />
      <Text style={[styles.factText, { color: colors.cardForeground }]}>{text}</Text>
    </View>
  );
}

function Tags({ items, empty }: { items: string[]; empty?: string }) {
  const colors = useColors();
  if (!items.length) return <Text style={[styles.muted, { color: colors.mutedForeground }]}>{empty}</Text>;
  return (
    <View style={styles.tags}>
      {items.map((item) => (
        <View key={item} style={[styles.tag, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.tagText, { color: colors.secondaryForeground }]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

function Banner({ icon, text, tone }: { icon: React.ComponentProps<typeof Feather>['name']; text: string; tone: 'warning' | 'info' }) {
  const colors = useColors();
  const color = tone === 'warning' ? colors.destructive : colors.primary;
  return (
    <View style={[styles.banner, { borderColor: color + '55', backgroundColor: color + '12' }]}>
      <Feather name={icon} size={15} color={color} />
      <Text style={[styles.bannerText, { color }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  saveBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  costRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  notes: { borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 80, fontFamily: 'Inter_500Medium', fontSize: 13, textAlignVertical: 'top' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  centeredText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, textAlign: 'center' },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  photoCounter: { position: 'absolute', right: 12, bottom: 12, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  photoCounterText: { color: '#fff', fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  content: { padding: 20, gap: 20 },
  titleBlock: { gap: 6 },
  type: { fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 23, letterSpacing: -0.5, lineHeight: 29 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  price: { fontFamily: 'Inter_700Bold', fontSize: 21 },
  perMonth: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 },
  factsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 9 },
  factText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  section: { gap: 10 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 22 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  tag: { borderRadius: 14, paddingHorizontal: 11, paddingVertical: 6 },
  tagText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  cardText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
  inlineAction: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  link: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  avatar: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  callButton: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 14, paddingHorizontal: 13, height: 40 },
  callText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 15, minHeight: 50 },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderWidth: 1, borderRadius: 13, padding: 12 },
  reportLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
  bannerText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 18 },
});
