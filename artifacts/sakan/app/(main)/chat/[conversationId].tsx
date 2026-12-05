import { RequireAuth } from '@/components/AuthGate';
import { Feather } from '@expo/vector-icons';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getGetConversationQueryKey,
  getGetMessagesQueryKey,
  getMessages,
  resolveApiUrl,
  useBlockUser,
  useGetConversation,
  useMarkConversationRead,
  useSendMessage,
  useUnblockUser,
  type Message,
} from '@workspace/api-client-react';
import { ReportSheet } from '@/components/ReportSheet';
import { useColors } from '@/hooks/useColors';
import { confirmAction } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';
import { formatRent } from '@/utils/listings';

/**
 * CHAT SCREEN (one conversation). The address contains the chat id: /chat/<conversationId>.
 * - Messages are loaded 30 at a time (scroll up for older ones).
 * - Every 4 seconds it asks the server for new messages ("polling" — not real-time sockets).
 * - When new messages appear while the chat is open, they are marked as read.
 * - Can attach the listing you came from, block/unblock the person, and report a message or user
 *   (long-press a message).
 */

const PAGE = 30; // messages per page

// After sending/reading/blocking: tell React Query to reload the chat list, this chat and the
// unread badge, so every screen shows the new state.
function refreshChatQueries(queryClient: ReturnType<typeof useQueryClient>) {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey[0];
      return typeof key === 'string' && (key.startsWith('/api/conversations') || key === '/api/me/unread-count');
    },
  });
}

function ChatScreen() {
  const { conversationId, listingId } = useLocalSearchParams<{ conversationId: string; listingId?: string }>();
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [attachListing, setAttachListing] = useState(Boolean(listingId));
  const [sendError, setSendError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ type: 'user' | 'message'; id: string } | null>(null);

  const conversation = useGetConversation(conversationId, {
    query: { queryKey: getGetConversationQueryKey(conversationId), refetchInterval: 15_000 },
  });
  // Messages, newest first. "Next page" = older messages (before the oldest one we have).
  // refetchInterval: 4_000 → check for new messages every 4 seconds.
  const messages = useInfiniteQuery({
    queryKey: [...getGetMessagesQueryKey(conversationId), 'infinite'],
    queryFn: ({ pageParam }) => getMessages(conversationId, { limit: PAGE, before: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? last.items[last.items.length - 1]?.createdAt : undefined),
    refetchInterval: 4_000,
  });
  const items = useMemo(() => messages.data?.pages.flatMap((page) => page.items) ?? [], [messages.data]);
  const newestId = items[0]?.id;

  const send = useSendMessage();
  const markRead = useMarkConversationRead();
  const block = useBlockUser();
  const unblock = useUnblockUser();

  // Whenever a new message shows up while the chat is open, it counts as read.
  useEffect(() => {
    if (!newestId) return;
    void markRead.mutateAsync({ conversationId }).then(() => refreshChatQueries(queryClient));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestId, conversationId]);

  const other = conversation.data?.otherUser;
  const canMessage = conversation.data?.canMessage ?? true;

  // SEND button: send the text (+ the listing if attached), clear the box, refresh the chat.
  const submit = async () => {
    const body = text.trim();
    if (!body || send.isPending) return;
    setSendError(null);
    try {
      await send.mutateAsync({
        conversationId,
        data: { body, sharedListingId: attachListing && listingId ? listingId : null },
      });
      setText('');
      setAttachListing(false);
      await refreshChatQueries(queryClient);
    } catch (error) {
      setSendError(getErrorMessage(error, t('common.somethingWentWrong')));
    }
  };

  // BLOCK / UNBLOCK button: unblock straight away; block only after "Are you sure?".
  const toggleBlock = () => {
    if (!other) return;
    if (conversation.data?.blockedByMe) {
      void unblock.mutateAsync({ userId: other.id }).then(() => refreshChatQueries(queryClient));
      return;
    }
    confirmAction({
      title: t('chat.block'),
      message: t('chat.blockConfirm'),
      confirmLabel: t('chat.block'),
      cancelLabel: t('common.cancel'),
      destructive: true,
      onConfirm: () => void block.mutateAsync({ data: { userId: other.id } }).then(() => refreshChatQueries(queryClient)),
    });
  };

  const renderItem = useCallback(
    ({ item }: { item: Message }) => (
      <Bubble message={item} onLongPress={() => !item.isMine && setReportTarget({ type: 'message', id: item.id })} />
    ),
    [],
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: other?.fullName ?? '',
          headerRight: () =>
            other ? (
              <View style={styles.headerActions}>
                <Pressable testID="chat-report" accessibilityRole="button" accessibilityLabel={t('chat.report')} hitSlop={8}
                  onPress={() => setReportTarget({ type: 'user', id: other.id })}>
                  <Feather name="flag" size={18} color={colors.mutedForeground} />
                </Pressable>
                <Pressable testID="chat-block" accessibilityRole="button" hitSlop={8} onPress={toggleBlock}>
                  <Text style={[styles.headerAction, { color: colors.destructive }]}>
                    {conversation.data?.blockedByMe ? t('chat.unblock') : t('chat.block')}
                  </Text>
                </Pressable>
              </View>
            ) : null,
        }}
      />
      <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={90}>
        {conversation.data?.listing ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/listings/${conversation.data!.listing!.id}`)}
            style={[styles.listingBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}
          >
            <Feather name="home" size={14} color={colors.primary} />
            <Text numberOfLines={1} style={[styles.listingBarText, { color: colors.cardForeground }]}>
              {t('chat.about', { title: conversation.data.listing.title })}
            </Text>
            <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
          </Pressable>
        ) : null}

        <View testID="safety-banner" style={[styles.safety, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <Feather name="shield" size={14} color={colors.primary} />
          <Text style={[styles.safetyText, { color: colors.secondaryForeground }]}>{t('verify.scam')}</Text>
        </View>
        <FlatList
          inverted
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.messages}
          onEndReached={() => {
            if (messages.hasNextPage && !messages.isFetchingNextPage) void messages.fetchNextPage();
          }}
          onEndReachedThreshold={0.3}
          ListFooterComponent={messages.isFetchingNextPage || messages.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
          ListEmptyComponent={
            messages.isLoading ? null : (
              <Text style={[styles.empty, { color: colors.mutedForeground }]}>{t('chat.noMessages')}</Text>
            )
          }
        />

        {!canMessage ? (
          <View style={[styles.blocked, { backgroundColor: colors.card, borderTopColor: colors.border, paddingBottom: insets.bottom + 12 }]}>
            <Text style={[styles.blockedText, { color: colors.mutedForeground }]}>
              {conversation.data?.blockedByMe ? t('chat.blockedByMe') : t('chat.cantMessage')}
            </Text>
          </View>
        ) : (
          <View style={[styles.composer, { backgroundColor: colors.card, borderTopColor: colors.border, paddingBottom: insets.bottom + 8 }]}>
            {attachListing ? (
              <View style={[styles.attachment, { backgroundColor: colors.secondary }]}>
                <Feather name="paperclip" size={12} color={colors.primary} />
                <Text style={[styles.attachmentText, { color: colors.secondaryForeground }]}>{t('chat.shareListing')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('common.cancel')} onPress={() => setAttachListing(false)} hitSlop={8}>
                  <Feather name="x" size={13} color={colors.mutedForeground} />
                </Pressable>
              </View>
            ) : null}
            {sendError ? <Text style={[styles.sendError, { color: colors.destructive }]}>{sendError}</Text> : null}
            <View style={styles.inputRow}>
              <TextInput
                testID="chat-input"
                value={text}
                onChangeText={setText}
                placeholder={t('chat.placeholder')}
                placeholderTextColor={colors.mutedForeground}
                multiline
                maxLength={2000}
                style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.input }]}
              />
              <Pressable
                testID="chat-send"
                accessibilityRole="button"
                accessibilityLabel={t('chat.send')}
                disabled={!text.trim() || send.isPending}
                onPress={() => void submit()}
                style={[styles.sendButton, { backgroundColor: text.trim() ? colors.primary : colors.mutedForeground }]}
              >
                {send.isPending ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Feather name="send" size={17} color={colors.primaryForeground} />
                )}
              </Pressable>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </>
  );
}

// One message bubble: mine on one side, theirs on the other. Long-press → report.
function Bubble({ message, onLongPress }: { message: Message; onLongPress: () => void }) {
  const colors = useColors();
  const mine = message.isMine;
  const time = new Date(message.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={350} style={[styles.bubbleRow, mine ? styles.mineRow : styles.theirsRow]}>
      <View style={[styles.bubble, { backgroundColor: mine ? colors.primary : colors.card, borderColor: colors.border }, !mine && styles.bubbleBorder]}>
        {message.sharedListing ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/listings/${message.sharedListing!.id}`)}
            style={[styles.sharedListing, { backgroundColor: mine ? colors.primaryForeground + '18' : colors.secondary }]}
          >
            {message.sharedListing.coverPhotoUrl ? (
              <Image source={{ uri: resolveApiUrl(message.sharedListing.coverPhotoUrl) }} style={styles.sharedImage} contentFit="cover" />
            ) : null}
            <View style={styles.flex}>
              <Text numberOfLines={1} style={[styles.sharedTitle, { color: mine ? colors.primaryForeground : colors.cardForeground }]}>
                {message.sharedListing.title}
              </Text>
              <Text style={[styles.sharedPrice, { color: mine ? colors.primaryForeground : colors.mutedForeground }]}>
                {formatRent(message.sharedListing.rentAmount, message.sharedListing.currency)}
              </Text>
            </View>
          </Pressable>
        ) : null}
        <Text style={[styles.bubbleText, { color: mine ? colors.primaryForeground : colors.cardForeground }]}>{message.body}</Text>
        <Text style={[styles.bubbleTime, { color: mine ? colors.primaryForeground : colors.mutedForeground }]}>{time}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  headerAction: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  listingBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  listingBarText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12 },
  messages: { padding: 14, gap: 8 },
  empty: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center', marginTop: 30, transform: [{ scaleY: -1 }] },
  bubbleRow: { flexDirection: 'row' },
  mineRow: { justifyContent: 'flex-end' },
  theirsRow: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9, gap: 6 },
  bubbleBorder: { borderWidth: 1 },
  bubbleText: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  bubbleTime: { fontFamily: 'Inter_400Regular', fontSize: 10, opacity: 0.75, alignSelf: 'flex-end' },
  sharedListing: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 12, padding: 7, minWidth: 200 },
  sharedImage: { width: 44, height: 44, borderRadius: 9 },
  sharedTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  sharedPrice: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 2 },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingTop: 8, gap: 6 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5 },
  attachmentText: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  sendError: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, maxHeight: 120, minHeight: 42, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, fontFamily: 'Inter_400Regular', fontSize: 14 },
  sendButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  safety: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10, borderBottomWidth: 1 },
  safetyText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 15 },
  blocked: { borderTopWidth: StyleSheet.hairlineWidth, padding: 14 },
  blockedText: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center' },
});

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function ChatScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="message-circle" title={t('chat.title')} reason={t('gate.reason.chat')}>
      <ChatScreen />
    </RequireAuth>
  );
}
