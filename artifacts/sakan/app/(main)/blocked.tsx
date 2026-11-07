import { RequireAuth } from '@/components/AuthGate';
import { useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { getGetBlockedUsersQueryKey, useGetBlockedUsers, useUnblockUser } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

/** BLOCKED USERS SCREEN: people I blocked (GET /api/blocks), each with an "Unblock" button. */
function BlockedScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const queryClient = useQueryClient();
  const blocked = useGetBlockedUsers({ query: { queryKey: getGetBlockedUsersQueryKey() } });
  const unblock = useUnblockUser();

  return (
    <>
      <Stack.Screen options={{ title: t('profile.blocked') }} />
      <FlatList
        data={blocked.data ?? []}
        keyExtractor={(item) => item.user.id}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        ListEmptyComponent={
          blocked.isLoading ? <ActivityIndicator color={colors.primary} /> : (
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>{t('admin.empty')}</Text>
          )
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.name, { color: colors.cardForeground }]}>{item.user.fullName}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={unblock.isPending}
              onPress={() =>
                void unblock.mutateAsync({ userId: item.user.id }).then(() =>
                  queryClient.invalidateQueries({ predicate: (q) => ['/api/blocks', '/api/conversations'].includes(String(q.queryKey[0])) }),
                )
              }
            >
              <Text style={[styles.action, { color: colors.primary }]}>{t('chat.unblock')}</Text>
            </Pressable>
          </View>
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 14, padding: 14 },
  name: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  action: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  empty: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center', marginTop: 30 },
});

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function BlockedScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="slash" title={t('profile.blocked')} reason={t('gate.reason.account')}>
      <BlockedScreen />
    </RequireAuth>
  );
}
