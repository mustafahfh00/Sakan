import { RequireAuth } from '@/components/AuthGate';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useCreateListing } from '@workspace/api-client-react';
import { ListingForm } from '@/components/ListingForm';
import { invalidateListingQueries } from '@/utils/listings';

/**
 * NEW LISTING SCREEN: shows the empty ListingForm (components/ListingForm.tsx) and, on submit,
 * sends POST /api/listings, then opens the new listing.
 */
function NewListingScreen() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const create = useCreateListing();

  return (
    <>
      <Stack.Screen options={{ title: t('listings.form.newTitle') }} />
      <ListingForm
        submitLabel={t('listings.form.create')}
        onSubmit={async (input) => {
          const listing = await create.mutateAsync({ data: input });
          await invalidateListingQueries(queryClient);
          router.replace(`/listings/${listing.id}`);
        }}
      />
    </>
  );
}

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function NewListingScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="plus-square" title={t('listings.form.newTitle')} reason={t('gate.reason.postListing')}>
      <NewListingScreen />
    </RequireAuth>
  );
}
