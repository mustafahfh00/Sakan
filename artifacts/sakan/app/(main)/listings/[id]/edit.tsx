import { RequireAuth } from '@/components/AuthGate';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { getGetListingQueryKey, useGetListing, useUpdateListing } from '@workspace/api-client-react';
import { ListingForm } from '@/components/ListingForm';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';
import { invalidateListingQueries } from '@/utils/listings';

/**
 * EDIT LISTING SCREEN (/listings/<id>/edit): loads the listing, shows the same ListingForm as
 * "new listing" filled with its current values, and saves with PATCH /api/listings/<id>.
 */
function EditListingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const listing = useGetListing(id, { query: { queryKey: getGetListingQueryKey(id), retry: false } });
  const update = useUpdateListing();

  return (
    <>
      <Stack.Screen options={{ title: t('listings.form.editTitle') }} />
      {listing.data ? (
        <ListingForm
          listing={listing.data}
          submitLabel={t('listings.form.save')}
          onSubmit={async (input) => {
            await update.mutateAsync({ listingId: id, data: input });
            await invalidateListingQueries(queryClient);
            router.back();
          }}
        />
      ) : (
        <View style={styles.centered}>
          {listing.isLoading ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={[styles.text, { color: colors.foreground }]}>
              {getErrorMessage(listing.error, t('listings.detail.notFound'))}
            </Text>
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  text: { fontFamily: 'Inter_600SemiBold', fontSize: 14, textAlign: 'center' },
});

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function EditListingScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="edit-2" title={t('listings.form.editTitle')} reason={t('gate.reason.postListing')}>
      <EditListingScreen />
    </RequireAuth>
  );
}
