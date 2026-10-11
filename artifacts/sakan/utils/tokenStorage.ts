import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// Saves the login token ON THE DEVICE, so you stay logged in after closing the app.
// Phone: SecureStore (encrypted storage). Browser: localStorage.
// expo-secure-store has no web implementation; in the browser fall back to localStorage.
const isWeb = Platform.OS === 'web';

// Read the saved token (null if none).
export async function readToken(key: string): Promise<string | null> {
  if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

// Save the token (after login/register).
export async function writeToken(key: string, value: string): Promise<void> {
  if (isWeb) {
    globalThis.localStorage?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

// Delete the token (logout).
export async function deleteToken(key: string): Promise<void> {
  if (isWeb) {
    globalThis.localStorage?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
