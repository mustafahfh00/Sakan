import { Feather } from '@expo/vector-icons';
import { Stack, router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getGetConversationsQueryKey, useGetConversations, type Conversation } from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { initials } from '@/components/RoommateCard';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';

/**
 * MESSAGES: the list of my conversations (person, listing, last message, unread badge).
 * Opened from the 💬 icon in the header or from the menu. Refreshes every 10 seconds to show new
 * messages. Tap one to open the chat screen.
 */

// Time of the last message: "14:05" if today, otherwise "11 Oct".
function shortTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function Conversations() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const conversations = useGetConversations({
    query: { queryKey: getGetConversationsQueryKey(), refetchInterval: 10_000 },
  });
  const open = useCallback((id: string) => router.push({ pathname: '/chat/[conversationId]', params: { conversationId: id } }), []);

  const renderItem = useCallback(
    ({ item }: { item: Conversation }) => {
      const preview = item.lastMessage
        ? `${item.lastMessage.isMine ? `${t('chat.you')}: ` : ''}${item.lastMessage.body}`
        : t('chat.noMessages');
      return (
        <Pressable
          testID={`conversation-${item.id}`}
          accessibilityRole="button"
          onPress={() => open(item.id)}
          style={({ pressed }) => [styles.row, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.9 : 1 }]}
        >
          <View style={[styles.avatar, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.avatarText, { color: colors.primary }]}>{initials(item.otherUser.fullName)}</Text>
          </View>
          <View style={styles.flex}>
            <View style={styles.topLine}>
              <Text numberOfLines={1} style={[styles.name, { color: colors.cardForeground }]}>{item.otherUser.fullName}</Text>
              <Text style={[styles.time, { color: colors.mutedForeground }]}>{shortTime(item.lastMessageAt)}</Text>
            </View>
            {item.listing ? (
              <Text numberOfLines={1} style={[styles.listing, { color: colors.primary }]}>{item.listing.title}</Text>
            ) : null}
            <View style={styles.topLine}>
              <Text numberOfLines={1} style={[styles.preview, { color: item.unreadCount ? colors.cardForeground : colors.mutedForeground }]}>
                {item.blockedByMe ? t('chat.blockedByMe') : preview}
              </Text>
              {item.unreadCount ? (
                <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                  <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>{item.unreadCount}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>
      );
    },
    [colors, open, t],
  );

  return (
    <>
      <Stack.Screen options={{ title: t('chat.title') }} />
      <FlatList
        testID="messages-list"
        data={conversations.data ?? []}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{t('chat.subtitle')}</Text>
          </View>
        }
        ListEmptyComponent={
          conversations.isLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />
          ) : (
            <View style={styles.empty}>
              <Feather name="message-circle" size={28} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {conversations.isError ? getErrorMessage(conversations.error, t('common.somethingWentWrong')) : t('chat.empty')}
              </Text>
              <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>{t('chat.emptyHint')}</Text>
            </View>
          )
        }
        refreshControl={
          <RefreshControl refreshing={conversations.isRefetching} onRefresh={() => void conversations.refetch()} tintColor={colors.primary} />
        }
      />
    </>
  );
}

// Needs an account: guests see why (components/AuthGate.tsx). The header's Messages icon already
// asks guests to sign in before coming here; this covers links opened directly.
export default function MessagesScreen() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="message-circle" title={t('chat.title')} reason={t('gate.reason.chat')}>
      <Conversations />
    </RequireAuth>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 20, paddingTop: 14 },
  header: { gap: 6, marginBottom: 16 },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.2 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: -0.7 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 12 },
  avatar: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  flex: { flex: 1, gap: 3 },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 14 },
  time: { fontFamily: 'Inter_400Regular', fontSize: 11 },
  listing: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  preview: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, textAlign: 'center' },
  emptyHint: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 19, paddingHorizontal: 20 },
});
