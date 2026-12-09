import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { uploadDocument, uploadPhoto } from '@workspace/api-client-react';

/**
 * Opens the gallery, uploads the chosen photo and returns its address, or null if cancelled.
 * Listing photos are public (POST /api/photos). With a `purpose` the photo is PRIVATE (POST /api/documents): ID
 * photos for verification and maintenance photos can only be opened by the right people.
 */
export async function pickAndUploadImage(purpose?: 'verification' | 'maintenance'): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 0.7 });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  const name = asset.fileName ?? `photo-${Date.now()}.jpg`;
  const type = asset.mimeType ?? 'image/jpeg';
  // React Native's FormData takes { uri, name, type }; the browser needs a real Blob.
  const file = Platform.OS === 'web' ? await (await fetch(asset.uri)).blob() : ({ uri: asset.uri, name, type } as unknown as Blob);
  return purpose ? (await uploadDocument({ file }, { purpose })).url : (await uploadPhoto({ file })).url;
}
