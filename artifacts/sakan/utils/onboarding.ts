import AsyncStorage from '@react-native-async-storage/async-storage';

// Remembers (on this device) that the visitor has closed the introduction at the top of the Home feed
// (or signed in), so it isn't shown again.
const WELCOME_SEEN_KEY = 'sakan_welcome_seen';

export async function hasSeenWelcome(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(WELCOME_SEEN_KEY)) === '1';
  } catch {
    return false;
  }
}

export function markWelcomeSeen(): void {
  void AsyncStorage.setItem(WELCOME_SEEN_KEY, '1').catch(() => undefined);
}
