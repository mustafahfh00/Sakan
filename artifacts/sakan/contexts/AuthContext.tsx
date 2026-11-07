/**
 * AUTH CONTEXT — remembers WHO IS LOGGED IN, for the whole app.
 *
 * A "context" is a value shared with every screen. Any screen can call `useAuth()` to get:
 *   token        → the login token (null = not logged in)
 *   user         → the logged-in user's profile (name, role, university...)
 *   login()      → log in with email + password
 *   register()   → create an account
 *   signOut()    → log out
 *   updateProfile(), refetchProfile()
 *
 * The token is saved on the device (utils/tokenStorage.ts), so you stay logged in
 * after closing the app.
 */
import {
  getGetMeQueryKey,
  useGetMe,
  useLogin,
  useRegister,
  useUpdateMe,
} from '@workspace/api-client-react';
import type {
  AuthResponse,
  LoginRequest,
  ProfileUpdate,
  RegisterRequest,
  UserProfile,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { deleteToken, readToken, writeToken } from '@/utils/tokenStorage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

// The name under which the token is saved on the device.
export const ACCESS_TOKEN_KEY = 'sakan_access_token';

// Everything useAuth() gives to the screens.
type AuthContextValue = {
  isReady: boolean;
  token: string | null;
  user: UserProfile | undefined;
  isLoadingProfile: boolean;
  profileError: unknown;
  login: (input: LoginRequest) => Promise<void>;
  register: (input: RegisterRequest) => Promise<void>;
  updateProfile: (input: ProfileUpdate) => Promise<UserProfile>;
  signOut: () => Promise<void>;
  refetchProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

// Wraps the whole app (see app/_layout.tsx) and holds the login state.
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false); // true once we checked the device for a saved token
  // Generated hooks that call the server (POST /auth/login, POST /auth/register, PATCH /me).
  const loginMutation = useLogin();
  const registerMutation = useRegister();
  const updateMutation = useUpdateMe();
  // GET /api/me — loads my profile, only when I have a token.
  const profileQuery = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: isReady && Boolean(token),
      retry: false,
      staleTime: 60_000,
    },
  });

  // When the app opens: read the saved token from the device (if any).
  useEffect(() => {
    let cancelled = false;
    void readToken(ACCESS_TOKEN_KEY)
      .then((savedToken) => {
        if (!cancelled) setToken(savedToken);
      })
      .catch(() => {
        if (!cancelled) setToken(null);
      })
      .finally(() => {
        if (!cancelled) setIsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // After login/register: save the token on the device and remember the profile.
  // Then reload what was fetched as a guest (e.g. a listing without the owner's phone),
  // so the screen the user returns to shows the signed-in version.
  const saveSession = useCallback(
    async (response: AuthResponse) => {
      await writeToken(ACCESS_TOKEN_KEY, response.accessToken);
      setToken(response.accessToken);
      queryClient.setQueryData(getGetMeQueryKey(), response.user);
      void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== getGetMeQueryKey()[0] });
    },
    [queryClient],
  );

  // LOGIN: send email + password to the server; on success save the session.
  const login = useCallback(
    async (input: LoginRequest) => {
      const response = await loginMutation.mutateAsync({ data: input });
      await saveSession(response);
    },
    [loginMutation, saveSession],
  );

  // REGISTER: create the account; the server logs you in straight away.
  const register = useCallback(
    async (input: RegisterRequest) => {
      const response = await registerMutation.mutateAsync({ data: input });
      await saveSession(response);
    },
    [registerMutation, saveSession],
  );

  // UPDATE PROFILE: send the changes, then show the new profile everywhere.
  const updateProfile = useCallback(
    async (input: ProfileUpdate) => {
      const updatedProfile = await updateMutation.mutateAsync({ data: input });
      queryClient.setQueryData(getGetMeQueryKey(), updatedProfile);
      return updatedProfile;
    },
    [queryClient, updateMutation],
  );

  // LOG OUT: delete the token and forget all cached server data.
  const signOut = useCallback(async () => {
    try {
      await deleteToken(ACCESS_TOKEN_KEY);
    } finally {
      setToken(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const refetchProfile = useCallback(async () => {
    await profileQuery.refetch();
  }, [profileQuery]);

  // If the server says the token is invalid/expired (401) or the account is banned (403),
  // log out automatically → the app goes back to the login screen.
  useEffect(() => {
    const status = (profileQuery.error as { status?: number } | null)?.status;
    if (status === 401 || status === 403) {
      void signOut();
    }
  }, [profileQuery.error, signOut]);

  // The value shared with all screens (useMemo = only rebuilt when something changes).
  const value = useMemo<AuthContextValue>(
    () => ({
      isReady,
      token,
      user: profileQuery.data,
      isLoadingProfile: Boolean(token) && profileQuery.isLoading,
      profileError: profileQuery.error,
      login,
      register,
      updateProfile,
      signOut,
      refetchProfile,
    }),
    [
      isReady,
      token,
      profileQuery.data,
      profileQuery.isLoading,
      profileQuery.error,
      login,
      register,
      updateProfile,
      signOut,
      refetchProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// The hook screens use:  const { user, login, signOut } = useAuth();
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
