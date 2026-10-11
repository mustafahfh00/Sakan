"""In-app chat (messaging) and blocking.

    GET  /api/conversations                     → my chats (Chat tab), most recent first
    POST /api/conversations                     → open a chat with someone (or reuse the existing one)
    GET  /api/conversations/{id}                → one chat's header info
    GET  /api/conversations/{id}/messages       → messages, newest first (pages of 50)
    POST /api/conversations/{id}/messages       → send a message
    POST /api/conversations/{id}/read           → mark the chat as read
    GET  /api/me/unread-count                   → number for the red badge on the Chat tab
    GET/POST/DELETE /api/blocks                 → list / block / unblock people

Not "real-time": the app asks for new messages every 4 seconds (polling).
"""

import datetime as dt
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from .. import models as m
from ..dependencies import CurrentUserId, SessionDep
from ..errors import ApiError, error_responses
from ..listings import listing_refs
from ..profiles import active_user
from ..schemas import (
    BlockedUser,
    BlockInput,
    Conversation,
    Message,
    MessagePage,
    MessagePageParams,
    SendMessage,
    StartConversation,
    UnreadCount,
    UserRef,
)

router = APIRouter(tags=["messaging"])

CONVERSATION_NOT_FOUND = ApiError(404, "CONVERSATION_NOT_FOUND", "This conversation does not exist.")
BLOCKED = ApiError(403, "BLOCKED", "You can't message this person.")


# Has A blocked B? Has B blocked A? (also used by other routers)
async def blocked_between(session: SessionDep, a: uuid.UUID, b: uuid.UUID) -> tuple[bool, bool]:
    """(a blocked b, b blocked a)."""
    rows = (
        await session.execute(
            select(m.Block.blocker_id).where(
                or_(
                    and_(m.Block.blocker_id == a, m.Block.blocked_id == b),
                    and_(m.Block.blocker_id == b, m.Block.blocked_id == a),
                )
            )
        )
    ).scalars().all()
    return a in rows, b in rows


# Security: makes sure I am IN this chat (else 404, so nobody can read other people's chats),
# and returns the other person's id.
async def _other_participant(session: SessionDep, conversation_id: uuid.UUID, me: uuid.UUID) -> uuid.UUID:
    """The other member of a conversation I belong to (404 if I'm not in it)."""
    members = (
        await session.execute(
            select(m.ConversationParticipant.user_id).where(m.ConversationParticipant.conversation_id == conversation_id)
        )
    ).scalars().all()
    if me not in members:
        raise CONVERSATION_NOT_FOUND
    others = [member for member in members if member != me]
    return others[0] if others else me


# Loads name + role (+ banned or not) for several users at once.
async def _user_refs(session: SessionDep, ids: set[uuid.UUID]) -> dict[uuid.UUID, tuple[UserRef, bool]]:
    rows = (
        await session.execute(select(m.User.id, m.User.full_name, m.User.role, m.User.is_banned).where(m.User.id.in_(ids)))
    ).all()
    return {r.id: (UserRef(id=r.id, fullName=r.full_name, role=r.role), r.is_banned) for r in rows}


# Converts a message row to the answer shape. isMine=True → the app shows it on the right side.
def _message_out(row: m.Message, me: uuid.UUID, refs: dict) -> Message:  # type: ignore[type-arg]
    return Message(
        id=row.id,
        conversationId=row.conversation_id,
        senderId=row.sender_id,
        body=row.body,
        sharedListing=refs.get(row.shared_listing_id) if row.shared_listing_id else None,
        createdAt=row.created_at,
        isMine=row.sender_id == me,
    )


# Builds my chat list (or just one chat if `only` is given). For each chat it collects:
# the other person, the listing it's about, the last message, how many messages are unread,
# and whether messaging is allowed (not blocked / not banned). Most recent chat first.
async def _conversations(session: SessionDep, me: uuid.UUID, only: uuid.UUID | None = None) -> list[Conversation]:
    # The chats I am in.
    mine =select(m.ConversationParticipant.conversation_id).where(m.ConversationParticipant.user_id == me)
    if only is not None:
        mine = mine.where(m.ConversationParticipant.conversation_id == only)
    rows = (
        await session.execute(
            select(m.Conversation, m.ConversationParticipant.user_id.label("other_id"))
            .join(m.ConversationParticipant, m.ConversationParticipant.conversation_id == m.Conversation.id)
            .where(m.Conversation.id.in_(mine), m.ConversationParticipant.user_id != me)
        )
    ).all()
    if not rows:
        return []
    ids = [row.Conversation.id for row in rows]

    # Latest message per conversation (Postgres DISTINCT ON).
    last = {
        msg.conversation_id: msg
        for msg in (
            await session.execute(
                select(m.Message)
                .where(m.Message.conversation_id.in_(ids))
                .distinct(m.Message.conversation_id)
                .order_by(m.Message.conversation_id, m.Message.created_at.desc())
            )
        ).scalars()
    }
    # Unread = messages from the other person that arrived after I last read the chat.
    my_part = m.ConversationParticipant
    unread = dict(
        (
            await session.execute(
                select(m.Message.conversation_id, func.count())
                .join(my_part, and_(my_part.conversation_id == m.Message.conversation_id, my_part.user_id == me))
                .where(
                    m.Message.conversation_id.in_(ids),
                    m.Message.sender_id != me,
                    or_(my_part.last_read_at.is_(None), m.Message.created_at > my_part.last_read_at),
                )
                .group_by(m.Message.conversation_id)
            )
        ).tuples().all()
    )
    users = await _user_refs(session, {row.other_id for row in rows})
    listings = await listing_refs(
        session,
        {row.Conversation.listing_id for row in rows if row.Conversation.listing_id}
        | {msg.shared_listing_id for msg in last.values() if msg.shared_listing_id},
    )
    # Who I blocked, and who blocked me.
    my_blocks = set(
        (await session.execute(select(m.Block.blocked_id).where(m.Block.blocker_id == me))).scalars().all()
    )
    blocking_me = set(
        (await session.execute(select(m.Block.blocker_id).where(m.Block.blocked_id == me))).scalars().all()
    )

    result = []
    for row in rows:
        conversation: m.Conversation = row.Conversation
        other, other_banned = users[row.other_id]
        message = last.get(conversation.id)
        result.append(
            Conversation(
                id=conversation.id,
                otherUser=other,
                listing=listings.get(conversation.listing_id) if conversation.listing_id else None,
                lastMessage=_message_out(message, me, listings) if message else None,
                unreadCount=unread.get(conversation.id, 0),
                lastMessageAt=conversation.last_message_at,
                blockedByMe=row.other_id in my_blocks,
                canMessage=not (row.other_id in my_blocks or row.other_id in blocking_me or other_banned),
            )
        )
    epoch = dt.datetime.min.replace(tzinfo=dt.timezone.utc)
    result.sort(key=lambda c: c.lastMessageAt or epoch, reverse=True)
    return result


# MY CHATS (Chat tab; the app refreshes this every 10 seconds).
@router.get("/conversations", operation_id="getConversations", summary="Your conversations, most recent first",
            responses=error_responses(401))
async def get_conversations(user_id: CurrentUserId, session: SessionDep) -> list[Conversation]:
    viewer = await active_user(session, user_id)
    return await _conversations(session, viewer.id)


# START A CHAT ("Message owner" button). Rules: not with yourself, not with banned or blocked
# people. If we already have a chat, reuse it (one chat per pair of people).
@router.post("/conversations", operation_id="startConversation", summary="Open (or reuse) a chat with someone",
             responses=error_responses(400, 401, 403, 404))
async def start_conversation(body: StartConversation, user_id: CurrentUserId, session: SessionDep) -> Conversation:
    viewer = await active_user(session, user_id)
    if body.userId == viewer.id:
        raise ApiError(400, "CANNOT_MESSAGE_SELF", "You can't message yourself.")
    other = await session.get(m.User, body.userId)
    if other is None or other.is_banned:
        raise ApiError(404, "USER_NOT_FOUND", "This person is not available.")
    if any(await blocked_between(session, viewer.id, other.id)):
        raise BLOCKED
    if body.listingId is not None:
        listing = await session.get(m.Listing, body.listingId)
        if listing is None or listing.status == "removed":
            raise ApiError(400, "INVALID_LISTING", "This listing is no longer available.")

    # One conversation per pair of people.
    part = m.ConversationParticipant
    existing = await session.scalar(
        select(part.conversation_id)
        .where(part.user_id.in_([viewer.id, other.id]))
        .group_by(part.conversation_id)
        .having(func.count(func.distinct(part.user_id)) == 2)
        .limit(1)
    )
    # No chat yet → create it and add both people as participants.
    if existing is None:
        existing = uuid.uuid4()
        session.add(m.Conversation(id=existing, listing_id=body.listingId))
        await session.flush()
        session.add_all([part(conversation_id=existing, user_id=viewer.id), part(conversation_id=existing, user_id=other.id)])
        await session.commit()
    elif body.listingId is not None:
        # Show the listing they're asking about now.
        await session.execute(update(m.Conversation).where(m.Conversation.id == existing).values(listing_id=body.listingId))
        await session.commit()
    return (await _conversations(session, viewer.id, only=existing))[0]


# ONE CHAT's info (the chat screen's header). 404 if I'm not in it.
@router.get("/conversations/{conversationId}", operation_id="getConversation", summary="One conversation",
            responses=error_responses(401, 404))
async def get_conversation(conversationId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Conversation:
    viewer = await active_user(session, user_id)
    found = await _conversations(session, viewer.id, only=conversationId)
    if not found:
        raise CONVERSATION_NOT_FOUND
    return found[0]


# MESSAGES of a chat, newest first, 50 at a time. To load older ones the app sends
# `before=<date of the oldest message it has>`. We fetch 1 extra to know if there are more (hasMore).
@router.get("/conversations/{conversationId}/messages", operation_id="getMessages",
            summary="Messages, newest first; pass `before` to load older ones", responses=error_responses(401, 404))
async def get_messages(
    conversationId: uuid.UUID, params: Annotated[MessagePageParams, Query()], user_id: CurrentUserId, session: SessionDep
) -> MessagePage:
    viewer = await active_user(session, user_id)
    await _other_participant(session, conversationId, viewer.id)
    query = select(m.Message).where(m.Message.conversation_id == conversationId)
    if params.before is not None:
        query = query.where(m.Message.created_at < params.before)
    rows = (await session.execute(query.order_by(m.Message.created_at.desc()).limit(params.limit + 1))).scalars().all()
    page = rows[: params.limit]
    refs = await listing_refs(session, {row.shared_listing_id for row in page if row.shared_listing_id})
    return MessagePage(items=[_message_out(row, viewer.id, refs) for row in page], hasMore=len(rows) > params.limit)


# SEND A MESSAGE: I must be in the chat, and nobody is blocked/banned. Saves the message,
# updates the chat's "last message" time, and marks the chat as read for me.
@router.post("/conversations/{conversationId}/messages", operation_id="sendMessage", summary="Send a message",
             status_code=201, responses=error_responses(400, 401, 403, 404))
async def send_message(conversationId: uuid.UUID, body: SendMessage, user_id: CurrentUserId, session: SessionDep) -> Message:
    viewer = await active_user(session, user_id)
    other_id = await _other_participant(session, conversationId, viewer.id)
    other = await session.get(m.User, other_id)
    if other is None or other.is_banned or any(await blocked_between(session, viewer.id, other_id)):
        raise BLOCKED
    if body.sharedListingId is not None:
        listing = await session.get(m.Listing, body.sharedListingId)
        if listing is None or listing.status == "removed":
            raise ApiError(400, "INVALID_LISTING", "This listing is no longer available.")

    message = m.Message(
        id=uuid.uuid4(), conversation_id=conversationId, sender_id=viewer.id, body=body.body,
        shared_listing_id=body.sharedListingId,
    )
    session.add(message)
    await session.flush()
    await session.refresh(message)
    await session.execute(
        update(m.Conversation).where(m.Conversation.id == conversationId).values(last_message_at=message.created_at)
    )
    await session.execute(
        update(m.ConversationParticipant)
        .where(m.ConversationParticipant.conversation_id == conversationId, m.ConversationParticipant.user_id == viewer.id)
        .values(last_read_at=message.created_at)
    )
    await session.commit()
    refs = await listing_refs(session, {body.sharedListingId} if body.sharedListingId else set())
    return _message_out(message, viewer.id, refs)


# MARK AS READ: called when I open a chat (sets my last_read_at = now, so unread becomes 0).
@router.post("/conversations/{conversationId}/read", operation_id="markConversationRead",
             summary="Mark everything in a conversation as read", status_code=204, response_class=Response,
             responses=error_responses(401, 404))
async def mark_read(conversationId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    await _other_participant(session, conversationId, viewer.id)
    await session.execute(
        update(m.ConversationParticipant)
        .where(m.ConversationParticipant.conversation_id == conversationId, m.ConversationParticipant.user_id == viewer.id)
        .values(last_read_at=func.now())
    )
    await session.commit()
    return Response(status_code=204)


# UNREAD COUNT across all my chats (the red badge on the Chat tab; refreshed every 30 s).
@router.get("/me/unread-count", operation_id="getUnreadCount", summary="Unread messages across all conversations",
            responses=error_responses(401))
async def get_unread_count(user_id: CurrentUserId, session: SessionDep) -> UnreadCount:
    viewer = await active_user(session, user_id)
    part = m.ConversationParticipant
    count = await session.scalar(
        select(func.count())
        .select_from(m.Message)
        .join(part, and_(part.conversation_id == m.Message.conversation_id, part.user_id == viewer.id))
        .where(m.Message.sender_id != viewer.id, or_(part.last_read_at.is_(None), m.Message.created_at > part.last_read_at))
    )
    return UnreadCount(count=count or 0)


# PEOPLE I BLOCKED ("Blocked users" screen).
@router.get("/blocks", operation_id="getBlockedUsers", summary="People you have blocked", responses=error_responses(401))
async def get_blocks(user_id: CurrentUserId, session: SessionDep) -> list[BlockedUser]:
    viewer = await active_user(session, user_id)
    rows = (
        await session.execute(
            select(m.Block.created_at, m.User.id, m.User.full_name, m.User.role)
            .join(m.User, m.User.id == m.Block.blocked_id)
            .where(m.Block.blocker_id == viewer.id)
            .order_by(m.Block.created_at.desc())
        )
    ).all()
    return [BlockedUser(user=UserRef(id=r.id, fullName=r.full_name, role=r.role), createdAt=r.created_at) for r in rows]


# BLOCK SOMEONE. "on_conflict_do_nothing" = blocking twice is harmless.
@router.post("/blocks", operation_id="blockUser", summary="Block someone (they can't message you)", status_code=204,
             response_class=Response, responses=error_responses(400, 401, 404))
async def block_user(body: BlockInput, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    if body.userId == viewer.id:
        raise ApiError(400, "CANNOT_BLOCK_SELF", "You can't block yourself.")
    if await session.get(m.User, body.userId) is None:
        raise ApiError(404, "USER_NOT_FOUND", "This person is not available.")
    await session.execute(
        pg_insert(m.Block).values(blocker_id=viewer.id, blocked_id=body.userId).on_conflict_do_nothing()
    )
    await session.commit()
    return Response(status_code=204)


# UNBLOCK SOMEONE.
@router.delete("/blocks/{userId}", operation_id="unblockUser", summary="Unblock someone", status_code=204,
               response_class=Response, responses=error_responses(401))
async def unblock_user(userId: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> Response:
    viewer = await active_user(session, user_id)
    await session.execute(delete(m.Block).where(m.Block.blocker_id == viewer.id, m.Block.blocked_id == userId))
    await session.commit()
    return Response(status_code=204)
