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
import * as SecureStore from 'expo-secure-store';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

export const ACCESS_TOKEN_KEY = 'sakan_access_token';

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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const loginMutation = useLogin();
  const registerMutation = useRegister();
  const updateMutation = useUpdateMe();
  const profileQuery = useGetMe({
    query: {
      queryKey: getGetMeQueryKey(),
      enabled: isReady && Boolean(token),
      retry: false,
      staleTime: 60_000,
    },
  });

  useEffect(() => {
    let cancelled = false;
    void SecureStore.getItemAsync(ACCESS_TOKEN_KEY)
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

  const saveSession = useCallback(
    async (response: AuthResponse) => {
      await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, response.accessToken);
      setToken(response.accessToken);
      queryClient.setQueryData(getGetMeQueryKey(), response.user);
    },
    [queryClient],
  );

  const login = useCallback(
    async (input: LoginRequest) => {
      const response = await loginMutation.mutateAsync({ data: input });
      await saveSession(response);
    },
    [loginMutation, saveSession],
  );

  const register = useCallback(
    async (input: RegisterRequest) => {
      const response = await registerMutation.mutateAsync({ data: input });
      await saveSession(response);
    },
    [registerMutation, saveSession],
  );

  const updateProfile = useCallback(
    async (input: ProfileUpdate) => {
      const updatedProfile = await updateMutation.mutateAsync({ data: input });
      queryClient.setQueryData(getGetMeQueryKey(), updatedProfile);
      return updatedProfile;
    },
    [queryClient, updateMutation],
  );

  const signOut = useCallback(async () => {
    try {
      await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
    } finally {
      setToken(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const refetchProfile = useCallback(async () => {
    await profileQuery.refetch();
  }, [profileQuery]);

  useEffect(() => {
    const status = (profileQuery.error as { status?: number } | null)?.status;
    if (status === 401 || status === 403) {
      void signOut();
    }
  }, [profileQuery.error, signOut]);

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

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
