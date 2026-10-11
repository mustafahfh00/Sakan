import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { resolveApiUrl, type ListingSummary } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { STALE_AFTER_DAYS, daysSince, formatRent } from '@/utils/listings';

type Props = {
  listing: ListingSummary;
  onPress: (id: string) => void;
  /** Show the status badge even when the listing is available (used in "My listings"). */
  showStatus?: boolean;
};

/**
 * ONE LISTING CARD in a list: cover photo, title, rent, neighborhood, distance to the
 * university, rooms, and a "maybe outdated" badge if not confirmed for 30+ days. Tap → details.
 */
function ListingCardInner({ listing, onPress, showStatus = false }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const confirmedDays = daysSince(listing.lastConfirmedAt);
  const stale = confirmedDays > STALE_AFTER_DAYS;

  return (
    <Pressable
      testID={`listing-${listing.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${listing.title}, ${formatRent(listing.rentAmount, listing.currency)}`}
      onPress={() => onPress(listing.id)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius + 6, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      <View style={[styles.imageWrap, { backgroundColor: colors.secondary }]}>
        {listing.coverPhotoUrl ? (
          <Image
            source={{ uri: resolveApiUrl(listing.coverPhotoUrl) }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
            recyclingKey={listing.id}
          />
        ) : (
          <Feather name="home" size={34} color={colors.mutedForeground} />
        )}
        <View style={[styles.typeTag, { backgroundColor: colors.card }]}>
          <Text style={[styles.typeText, { color: colors.cardForeground }]}>{t(`listings.type.${listing.type}`)}</Text>
        </View>
        {showStatus || listing.status !== 'active' ? (
          <View style={[styles.statusTag, { backgroundColor: listing.status === 'active' ? colors.primary : colors.accent }]}>
            <Text style={[styles.typeText, { color: listing.status === 'active' ? colors.primaryForeground : colors.accentForeground }]}>
              {t(`listings.status.${listing.status}`)}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <View style={styles.priceRow}>
          <Text style={[styles.price, { color: colors.foreground }]}>{formatRent(listing.rentAmount, listing.currency)}</Text>
          <Text style={[styles.perMonth, { color: colors.mutedForeground }]}>{t('listings.perMonth')}</Text>
        </View>
        <Text numberOfLines={1} style={[styles.title, { color: colors.cardForeground }]}>
          {listing.title}
        </Text>
        <View style={styles.metaRow}>
          <Meta icon="map-pin" text={listing.neighborhood.nameEn} />
          <Meta
            icon="grid"
            text={listing.bedrooms === 0 ? t('listings.studio') : t('listings.bedrooms', { count: listing.bedrooms })}
          />
          <Meta icon="users" text={t('listings.occupants', { count: listing.maxOccupants })} />
        </View>
        <View style={styles.footerRow}>
          {listing.distanceKm != null ? (
            <Meta icon="navigation" text={t('listings.distance', { km: listing.distanceKm })} strong />
          ) : (
            <View />
          )}
          <Text style={[styles.confirmed, { color: stale ? colors.destructive : colors.mutedForeground }]}>
            {confirmedDays === 0
              ? t('listings.confirmedToday')
              : t('listings.confirmedDaysAgo', { count: confirmedDays })}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

function Meta({ icon, text, strong = false }: { icon: React.ComponentProps<typeof Feather>['name']; text: string; strong?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.meta}>
      <Feather name={icon} size={12} color={strong ? colors.primary : colors.mutedForeground} />
      <Text style={[styles.metaText, { color: strong ? colors.primary : colors.mutedForeground }]}>{text}</Text>
    </View>
  );
}

// memo = don't re-draw a card if its listing didn't change (keeps long lists smooth).
export const ListingCard = memo(ListingCardInner);

const styles = StyleSheet.create({
  card: { borderWidth: 1, overflow: 'hidden' },
  imageWrap: { height: 168, alignItems: 'center', justifyContent: 'center' },
  typeTag: { position: 'absolute', left: 10, top: 10, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 5 },
  statusTag: { position: 'absolute', right: 10, top: 10, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 5 },
  typeText: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  body: { padding: 13, gap: 6 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  price: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  perMonth: { fontFamily: 'Inter_400Regular', fontSize: 11 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  footerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, gap: 8 },
  confirmed: { fontFamily: 'Inter_400Regular', fontSize: 10 },
});
