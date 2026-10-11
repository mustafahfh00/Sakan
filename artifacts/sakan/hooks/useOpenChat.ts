import { router } from 'expo-router';
import { useStartConversation } from '@workspace/api-client-react';

/**
 * Open (or reuse) the chat with a user, optionally about a listing, and navigate to it.
 * Used by the "Message owner" / "Message" buttons:
 *   1) POST /api/conversations (the server reuses an existing chat if there is one)
 *   2) go to the chat screen app/(main)/chat/[conversationId].tsx
 */
export function useOpenChat() {
  const start = useStartConversation();
  const open = async (userId: string, listingId?: string) => {
    const conversation = await start.mutateAsync({ data: { userId, listingId: listingId ?? null } });
    router.push({
      pathname: '/chat/[conversationId]',
      params: listingId ? { conversationId: conversation.id, listingId } : { conversationId: conversation.id },
    });
  };
  return { open, isOpening: start.isPending, error: start.error };
}
