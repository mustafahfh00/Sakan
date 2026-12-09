import { zodResolver } from '@hookform/resolvers/zod';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { z } from 'zod/v4';
import {
  getGetNeighborhoodsQueryKey,
  resolveApiUrl,
  uploadPhoto,
  useGetNeighborhoods,
  type Amenity,
  type Bill,
  type ListingDetail,
  type ListingInput,
} from '@workspace/api-client-react';
import { ChipMultiSelect, ChipSelect } from '@/components/ChipSelect';
import { FormField } from '@/components/FormField';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';
import { AMENITIES, BILLS, FURNISHED_OPTIONS, GENDER_PREFERENCES, LISTING_TYPES } from '@/utils/listings';

/**
 * THE LISTING FORM — used by BOTH "New listing" and "Edit listing" screens.
 * Sections: type, title, description, rent + currency, bills, rooms, furnished, occupants,
 * gender preference, neighborhood, address, map position ("use my location"), amenities,
 * available-from date, and up to 10 photos (each one uploaded to the server as soon as it's picked).
 * The parent screen decides what happens on submit (create or update).
 */

const MAX_PHOTOS = 10;

// Mirrors the server's ListingInput rules (artifacts/api-server/app/schemas.py).
// Number fields are text while typing and converted on submit.
// The form's rules (Zod) — the same limits the server checks (title 5-160 chars, rent > 0, ...).
function makeSchema(t: TFunction) {
  const whole = (min: number, max: number, optional = false) =>
    z.string().trim().refine(
      (value) => (optional && value === '') || (/^-?\d+$/.test(value) && Number(value) >= min && Number(value) <= max),
      { message: t('listings.validation.numberRange', { min, max }) },
    );
  const text = (min: number, max: number) =>
    z.string().trim()
      .min(min, { message: t('listings.validation.tooShort', { min }) })
      .max(max, { message: t('listings.validation.tooLong', { max }) });

  return z.object({
    type: z.enum(LISTING_TYPES),
    title: text(5, 160),
    description: text(20, 3000),
    rentAmount: whole(1, 100_000_000),
    currency: z.enum(['IQD', 'USD']),
    deposit: whole(0, 100_000_000, true),
    bedrooms: whole(0, 20),
    bathrooms: whole(0, 10),
    maxOccupants: whole(1, 20),
    floor: whole(-3, 60, true),
    minRentalMonths: whole(1, 60, true),
    estimatedUtilities: whole(0, 100_000_000, true),
    rules: z.string().trim().max(2000),
    furnished: z.enum(FURNISHED_OPTIONS),
    genderPreference: z.enum(GENDER_PREFERENCES),
    neighborhoodId: z.number({ message: t('listings.validation.neighborhood') }).nullable().refine((v) => v != null, {
      message: t('listings.validation.neighborhood'),
    }),
    addressText: text(3, 300),
    availableFrom: z.string().trim().refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)), {
      message: t('listings.validation.date'),
    }),
    billsIncluded: z.array(z.enum(BILLS)),
    amenities: z.array(z.enum(AMENITIES)),
    photos: z.array(z.string()).max(MAX_PHOTOS),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
    showExactLocation: z.boolean(),
  });
}

export type ListingFormValues = z.infer<ReturnType<typeof makeSchema>>;

// Today's date as "YYYY-MM-DD".
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

// Starting values: the existing listing (edit) or empty fields (new).
function fromListing(listing?: ListingDetail): ListingFormValues {
  return {
    type: listing?.type ?? 'apartment',
    title: listing?.title ?? '',
    description: listing?.description ?? '',
    rentAmount: listing ? String(listing.rentAmount) : '',
    currency: listing?.currency ?? 'IQD',
    deposit: listing?.deposit != null ? String(listing.deposit) : '',
    minRentalMonths: listing?.minRentalMonths != null ? String(listing.minRentalMonths) : '',
    estimatedUtilities: listing?.estimatedUtilities != null ? String(listing.estimatedUtilities) : '',
    rules: listing?.rules ?? '',
    bedrooms: listing ? String(listing.bedrooms) : '1',
    bathrooms: listing ? String(listing.bathrooms) : '1',
    maxOccupants: listing ? String(listing.maxOccupants) : '1',
    floor: listing?.floor != null ? String(listing.floor) : '',
    furnished: listing?.furnished ?? 'yes',
    genderPreference: listing?.genderPreference ?? 'any',
    neighborhoodId: listing?.neighborhood.id ?? null,
    addressText: listing?.addressText ?? '',
    availableFrom: listing?.availableFrom ?? today(),
    billsIncluded: (listing?.billsIncluded ?? []) as Bill[],
    amenities: (listing?.amenities ?? []) as Amenity[],
    photos: listing?.photos.map((photo) => photo.url) ?? [],
    // Only the owner's own pin; an approximate (neighborhood) location is not a pin.
    lat: listing && !listing.location.approximate ? listing.location.lat : null,
    lng: listing && !listing.location.approximate ? listing.location.lng : null,
    showExactLocation: listing?.showExactLocation ?? false,
  };
}

// Converts the form's text fields into the exact data the server expects (numbers, nulls...).
function toListingInput(values: ListingFormValues): ListingInput {
  const optionalInt = (value: string) => (value.trim() === '' ? null : Number(value));
  return {
    type: values.type,
    title: values.title.trim(),
    description: values.description.trim(),
    rentAmount: Number(values.rentAmount),
    currency: values.currency,
    deposit: optionalInt(values.deposit),
    minRentalMonths: optionalInt(values.minRentalMonths),
    estimatedUtilities: optionalInt(values.estimatedUtilities),
    rules: values.rules.trim() || null,
    bedrooms: Number(values.bedrooms),
    bathrooms: Number(values.bathrooms),
    maxOccupants: Number(values.maxOccupants),
    floor: optionalInt(values.floor),
    furnished: values.furnished,
    genderPreference: values.genderPreference,
    neighborhoodId: values.neighborhoodId!,
    addressText: values.addressText.trim(),
    availableFrom: values.availableFrom.trim(),
    billsIncluded: values.billsIncluded,
    amenities: values.amenities,
    photos: values.photos,
    lat: values.lat,
    lng: values.lng,
    showExactLocation: values.lat != null && values.showExactLocation,
  };
}

/** Upload one picked image and return the URL to store on the listing. */
async function uploadAsset(asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const name = asset.fileName ?? `photo-${Date.now()}.jpg`;
  const type = asset.mimeType ?? 'image/jpeg';
  // React Native's FormData takes { uri, name, type }; the browser needs a real Blob.
  const file =
    Platform.OS === 'web'
      ? await (await fetch(asset.uri)).blob()
      : ({ uri: asset.uri, name, type } as unknown as Blob);
  const result = await uploadPhoto({ file });
  return result.url;
}

type Props = {
  listing?: ListingDetail;
  submitLabel: string;
  onSubmit: (input: ListingInput) => Promise<void>;
};

export function ListingForm({ listing, submitLabel, onSubmit }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<ListingFormValues>({ resolver: zodResolver(schema), defaultValues: fromListing(listing) });
  const [serverError, setServerError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [locating, setLocating] = useState(false);
  const neighborhoods = useGetNeighborhoods({ query: { queryKey: getGetNeighborhoodsQueryKey(), staleTime: 60 * 60_000 } });

  const photos = form.watch('photos');
  const lat = form.watch('lat');
  const lng = form.watch('lng');

  // ADD PHOTOS: open the phone's gallery, then upload each chosen photo (POST /api/photos)
  // and add its address to the form.
  const pickPhotos = async () => {
    setPhotoError(null);
    const remaining = MAX_PHOTOS - photos.length;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      quality: 0.7,
    });
    if (result.canceled) return;
    const assets = result.assets.slice(0, remaining);
    setUploading(assets.length);
    for (const asset of assets) {
      try {
        const url = await uploadAsset(asset);
        form.setValue('photos', [...form.getValues('photos'), url], { shouldDirty: true });
      } catch (error) {
        setPhotoError(getErrorMessage(error, t('common.somethingWentWrong')));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  // "USE MY LOCATION": ask permission, read the GPS position, and put it in the lat/lng fields.
  const pinCurrentLocation = async () => {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setServerError(t('listings.form.locationPermission'));
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      form.setValue('lat', Math.round(position.coords.latitude * 1e6) / 1e6, { shouldDirty: true });
      form.setValue('lng', Math.round(position.coords.longitude * 1e6) / 1e6, { shouldDirty: true });
    } catch (error) {
      setServerError(getErrorMessage(error, t('common.somethingWentWrong')));
    } finally {
      setLocating(false);
    }
  };

  // SUBMIT: check the form, convert it, and give it to the parent screen (create or update).
  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await onSubmit(toListingInput(values));
    } catch (error) {
      setServerError(getErrorMessage(error, t('common.somethingWentWrong')));
    }
  });

  const textField = (
    name: 'title' | 'description' | 'addressText' | 'availableFrom' | 'rules',
    label: string,
    extra: Partial<React.ComponentProps<typeof FormField>> = {},
  ) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <FormField
          testID={`listing-${name}`}
          label={label}
          value={field.value}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
          {...extra}
        />
      )}
    />
  );

  const numberField = (
    name: 'rentAmount' | 'deposit' | 'minRentalMonths' | 'estimatedUtilities' | 'bedrooms' | 'bathrooms' | 'maxOccupants' | 'floor',
    label: string,
    allowNegative = false,
  ) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <FormField
          testID={`listing-${name}`}
          label={label}
          value={field.value}
          onChangeText={(value) => field.onChange(value.replace(allowNegative ? /[^0-9-]/g : /[^0-9]/g, ''))}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
          keyboardType={allowNegative ? 'numbers-and-punctuation' : 'number-pad'}
        />
      )}
    />
  );

  const chips = <K extends 'type' | 'currency' | 'furnished' | 'genderPreference'>(
    name: K,
    options: { value: ListingFormValues[K]; label: string }[],
  ) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <ChipSelect
          testID={`listing-${name}`}
          options={options}
          value={field.value}
          onChange={(value) => value != null && field.onChange(value)}
        />
      )}
    />
  );

  return (
    <KeyboardAwareScrollViewCompat
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]}
      bottomOffset={80}
      keyboardShouldPersistTaps="handled"
    >
      <Group title={t('listings.form.photos')} hint={t('listings.form.photosHint')}>
        <View style={styles.photoGrid}>
          {photos.map((url, index) => (
            <View key={url} style={[styles.photo, { backgroundColor: colors.secondary }]}>
              <Image source={{ uri: resolveApiUrl(url) }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <Pressable
                testID={`remove-photo-${index}`}
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
                onPress={() => form.setValue('photos', photos.filter((p) => p !== url), { shouldDirty: true })}
                style={styles.removePhoto}
              >
                <Feather name="x" size={13} color="#fff" />
              </Pressable>
            </View>
          ))}
          {photos.length < MAX_PHOTOS ? (
            <Pressable
              testID="add-photos"
              accessibilityRole="button"
              disabled={uploading > 0}
              onPress={() => void pickPhotos()}
              style={[styles.photo, styles.addPhoto, { borderColor: colors.input, backgroundColor: colors.card }]}
            >
              {uploading > 0 ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <>
                  <Feather name="camera" size={20} color={colors.primary} />
                  <Text style={[styles.addPhotoText, { color: colors.primary }]}>{t('listings.form.addPhotos')}</Text>
                </>
              )}
            </Pressable>
          ) : null}
        </View>
        {uploading > 0 ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('listings.form.uploading')}</Text> : null}
        {photoError ? <Text style={[styles.hint, { color: colors.destructive }]}>{photoError}</Text> : null}
      </Group>

      <Group title={t('listings.form.type')}>
        {chips('type', LISTING_TYPES.map((value) => ({ value, label: t(`listings.type.${value}`) })))}
      </Group>

      {textField('title', t('listings.form.title'), { placeholder: t('listings.form.titlePlaceholder') })}
      {textField('description', t('listings.form.description'), {
        placeholder: t('listings.form.descriptionPlaceholder'),
        multiline: true,
        textAlignVertical: 'top',
        inputStyle: styles.multiline,
      })}

      <Group title={t('listings.form.rent')}>
        {chips('currency', [
          { value: 'IQD', label: 'IQD' },
          { value: 'USD', label: 'USD' },
        ])}
        <View style={styles.row}>
          <View style={styles.flex}>{numberField('rentAmount', t('listings.form.rent'))}</View>
          <View style={styles.flex}>{numberField('deposit', t('listings.form.deposit'))}</View>
        </View>
      </Group>

      <View style={styles.row}>
        <View style={styles.flex}>{numberField('bedrooms', t('listings.form.bedrooms'))}</View>
        <View style={styles.flex}>{numberField('bathrooms', t('listings.form.bathrooms'))}</View>
      </View>
      <View style={styles.row}>
        <View style={styles.flex}>{numberField('maxOccupants', t('listings.form.maxOccupants'))}</View>
        <View style={styles.flex}>{numberField('floor', t('listings.form.floor'), true)}</View>
      </View>

      <Group title={t('listings.form.furnished')}>
        {chips('furnished', FURNISHED_OPTIONS.map((value) => ({ value, label: t(`listings.furnished.${value}`) })))}
      </Group>
      <Group title={t('listings.form.genderPreference')}>
        {chips('genderPreference', GENDER_PREFERENCES.map((value) => ({ value, label: t(`listings.gender.${value}`) })))}
      </Group>

      <Controller
        control={form.control}
        name="neighborhoodId"
        render={({ field, fieldState }) => (
          <Group title={t('listings.form.neighborhood')} error={fieldState.error?.message}>
            {neighborhoods.isLoading ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <ChipSelect
                testID="listing-neighborhood"
                options={(neighborhoods.data ?? []).map((n) => ({ value: n.id, label: n.nameEn }))}
                value={field.value}
                onChange={(value) => value != null && field.onChange(value)}
              />
            )}
          </Group>
        )}
      />
      {textField('addressText', t('listings.form.address'), { placeholder: t('listings.form.addressPlaceholder') })}

      <Group title={t('listings.form.location')}>
        {lat != null && lng != null ? (
          <View style={[styles.locationRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Feather name="map-pin" size={15} color={colors.primary} />
            <Text style={[styles.hint, styles.flex, { color: colors.cardForeground }]}>
              {t('listings.form.locationSet', { lat: lat.toFixed(5), lng: lng.toFixed(5) })}
            </Text>
            <Pressable
              testID="clear-location"
              accessibilityRole="button"
              onPress={() => {
                form.setValue('lat', null, { shouldDirty: true });
                form.setValue('lng', null, { shouldDirty: true });
              }}
            >
              <Text style={[styles.link, { color: colors.destructive }]}>{t('listings.form.clearLocation')}</Text>
            </Pressable>
          </View>
        ) : null}
        <Pressable
          testID="use-location"
          accessibilityRole="button"
          disabled={locating}
          onPress={() => void pinCurrentLocation()}
          style={[styles.locationButton, { borderColor: colors.primary }]}
        >
          {locating ? <ActivityIndicator color={colors.primary} /> : <Feather name="crosshair" size={15} color={colors.primary} />}
          <Text style={[styles.link, { color: colors.primary }]}>{t('listings.form.useMyLocation')}</Text>
        </Pressable>
        {lat != null ? (
          <Controller
            control={form.control}
            name="showExactLocation"
            render={({ field }) => (
              <View style={styles.switchRow}>
                <View style={styles.flex}>
                  <Text style={[styles.switchLabel, { color: colors.cardForeground }]}>{t('listings.form.showExact')}</Text>
                  <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('listings.form.showExactHint')}</Text>
                </View>
                <Switch
                  testID="listing-show-exact"
                  value={field.value}
                  onValueChange={field.onChange}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.primaryForeground}
                />
              </View>
            )}
          />
        ) : null}
      </Group>

      <Group title={t('plat.form.terms')}>
        <View style={styles.row}>
          <View style={styles.flex}>{numberField('minRentalMonths', t('plat.form.minMonths'))}</View>
          <View style={styles.flex}>{numberField('estimatedUtilities', t('plat.form.utilities'))}</View>
        </View>
        {textField('rules', t('plat.form.rules'), { multiline: true })}
      </Group>

      {textField('availableFrom', t('listings.form.availableFrom'), { keyboardType: 'numbers-and-punctuation', placeholder: today() })}

      <Controller
        control={form.control}
        name="billsIncluded"
        render={({ field }) => (
          <Group title={t('listings.form.bills')}>
            <ChipMultiSelect
              testID="listing-bills"
              options={BILLS.map((value) => ({ value, label: t(`listings.bill.${value}`) }))}
              values={field.value}
              onChange={field.onChange}
            />
          </Group>
        )}
      />
      <Controller
        control={form.control}
        name="amenities"
        render={({ field }) => (
          <Group title={t('listings.form.amenities')}>
            <ChipMultiSelect
              testID="listing-amenities"
              options={AMENITIES.map((value) => ({ value, label: t(`listings.amenity.${value}`) }))}
              values={field.value}
              onChange={field.onChange}
            />
          </Group>
        )}
      />

      {serverError ? (
        <View accessibilityRole="alert" style={[styles.errorBox, { backgroundColor: colors.destructive + '12', borderColor: colors.destructive + '42' }]}>
          <Feather name="alert-circle" size={16} color={colors.destructive} />
          <Text style={[styles.errorText, { color: colors.destructive }]}>{serverError}</Text>
        </View>
      ) : null}

      <PrimaryButton
        testID="listing-submit"
        title={form.formState.isSubmitting ? t('common.saving') : submitLabel}
        icon="check"
        loading={form.formState.isSubmitting}
        disabled={uploading > 0}
        onPress={() => void submit()}
      />
    </KeyboardAwareScrollViewCompat>
  );
}

// A titled block of fields, with an optional hint and error message.
function Group({ title, hint, error, children }: { title: string; hint?: string; error?: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.group}>
      <Text style={[styles.groupTitle, { color: colors.cardForeground }]}>{title}</Text>
      {hint ? <Text style={[styles.hint, { color: colors.mutedForeground }]}>{hint}</Text> : null}
      {children}
      {error ? <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 20 },
  group: { gap: 9 },
  groupTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  hint: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  multiline: { minHeight: 110, paddingTop: 12 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  photo: { width: 96, height: 96, borderRadius: 14, overflow: 'hidden' },
  addPhoto: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 5 },
  addPhotoText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  removePhoto: { position: 'absolute', top: 5, right: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: '#000a', alignItems: 'center', justifyContent: 'center' },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 13, padding: 11 },
  locationButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, borderWidth: 1, borderRadius: 15 },
  link: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  errorBox: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderWidth: 1, borderRadius: 14, padding: 13 },
  errorText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
});
