/**
 * ROOT LAYOUT — the first file that runs when the app opens. It wraps EVERY screen.
 *
 * It does 4 things:
 *  1) Tells the API client where the server is (EXPO_PUBLIC_API_URL) and how to get the login token.
 *  2) Creates the React Query client (it caches server answers so screens load fast).
 *  3) Loads the Inter font, keeping the splash screen visible until it's ready.
 *  4) Wraps the app in "providers" (login state, gestures, keyboard, safe area, crash protection).
 */
import '../global.css';
import '@/i18n';
import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { readToken } from '@/utils/tokenStorage';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import {
  setAuthTokenGetter,
  setBaseUrl,
} from '@workspace/api-client-react';
import { AuthProvider, ACCESS_TOKEN_KEY } from '@/contexts/AuthContext';
import { SearchProvider } from '@/contexts/SearchContext';
import { PhoneFrame, USE_PHONE_FRAME } from '@/components/PhoneFrame';

// 1) WHERE IS THE SERVER?
// EXPO_PUBLIC_API_URL (e.g. http://localhost:8080) for local development;
// on Replit, EXPO_PUBLIC_DOMAIN points at the deployed API over HTTPS.
if (process.env.EXPO_PUBLIC_API_URL) {
  setBaseUrl(process.env.EXPO_PUBLIC_API_URL);
} else if (process.env.EXPO_PUBLIC_DOMAIN) {
  setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);
}
// Before every request, read the saved login token so it is sent automatically (custom-fetch.ts).
setAuthTokenGetter(async () => {
  try {
    return await readToken(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
});
// Keep the splash screen until the fonts are loaded.
void SplashScreen.preventAutoHideAsync();

// 2) REACT QUERY: remembers server answers for 30 s (staleTime) so going back to a screen is instant,
// and retries a failed request once.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// The top-level screens: the welcome screen and the 3 groups (each folder in app/ is one).
function RootLayoutNav() {
  return (
    <Stack screenOptions={{ headerShown: false, headerBackTitle: 'Back' }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="welcome" />
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="(main)" options={{ headerShown: false }} />
    </Stack>
  );
}

// On a laptop/desktop browser, show the app inside a phone (components/PhoneFrame.web.tsx);
// on phones, and inside that phone, run the app itself.
export default function Root() {
  return USE_PHONE_FRAME ? <PhoneFrame /> : <RootLayout />;
}

function RootLayout() {
  // 3) Load the fonts.
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  // Hide the splash screen once fonts are ready (or failed — then the default font is used).
  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  // 4) Providers: each one gives a feature to every screen inside it.
  //    QueryClientProvider → server data caching   · GestureHandlerRootView → swipes/taps
  //    KeyboardProvider → keyboard handling          · SafeAreaProvider → avoid the phone notch
  //    AuthProvider → who is logged in               · ErrorBoundary → "Something went wrong" instead of a crash
  //    SearchProvider → the current housing / roommate search (kept apart from the profile)
  return (
    <QueryClientProvider client={queryClient}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <KeyboardProvider>
          <SafeAreaProvider>
            <AuthProvider>
              <SearchProvider>
                <ErrorBoundary>
                  <StatusBar style="dark" />
                  <RootLayoutNav />
                </ErrorBoundary>
              </SearchProvider>
            </AuthProvider>
          </SafeAreaProvider>
        </KeyboardProvider>
      </GestureHandlerRootView>
    </QueryClientProvider>
  );
}
