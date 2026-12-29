import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { ConversationParticipantWithConversationSummary } from '@zod/messaging/messaging.dto'
import { Conversation } from '@zod/generated'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { appConfig } from '../lib/appconfig'
import { computeSendOutcome } from './messaging.stateMachine'
import { ImageService } from './image.service'
import { closePair } from './matchQueue.service'
import { profileImagesRelation } from '@/db/includes/profileIncludes'
import {
  grantMessageImage,
  grantMessageImages,
  grantSummaryImage,
  grantSummaryImages,
} from './restrictedPhotoGrant'

// Business-error codes raised from the messaging service / route handlers.
// HTTP status mapping is the route's responsibility — do not bake it in here.
export const MessagingErrorCodes = {
  CONVERSATION_BLOCKED: 'CONVERSATION_BLOCKED',
  EMPTY_MESSAGE: 'EMPTY_MESSAGE',
  MESSAGE_NOT_FOUND: 'MESSAGE_NOT_FOUND',
  MESSAGE_NOT_EDITABLE: 'MESSAGE_NOT_EDITABLE',
  SELF_CONVERSATION: 'SELF_CONVERSATION',
} as const

export type MessagingErrorCode = (typeof MessagingErrorCodes)[keyof typeof MessagingErrorCodes]

export class MessagingError extends Error {
  readonly code: MessagingErrorCode

  constructor(code: MessagingErrorCode, message: string) {
    super(message)
    this.name = 'MessagingError'
    this.code = code
  }
}

const conversationSummaryInclude = {
  conversation: {
    include: {
      // Pair identity lives on the Conversation row itself (profileA/profileB) so
      // the mapper can resolve the partner profile without depending on the
      // participants list — required because PENDING conversations have only the
      // sender as a participant until the trust flag clears.
      // Whole galleries: which photo comes first depends on the pair's
      // eligibility (grantSummaryImages), so it can't be cut to one here.
      profileA: {
        include: {
          user: { select: { email: true } },
          profileImages: profileImagesRelation({ includeRestricted: true }),
        },
      },
      profileB: {
        include: {
          user: { select: { email: true } },
          profileImages: profileImagesRelation({ includeRestricted: true }),
        },
      },
      participants: {
        select: {
          profileId: true,
          isCallable: true,
          isMuted: true,
          isArchived: true,
          lastReadAt: true,
        },
      },
      messages: {
        take: 1,
        orderBy: {
          createdAt: 'desc' as const,
        },
      },
    },
  },
}

export const messageWithSenderInclude = {
  sender: {
    select: {
      id: true,
      publicName: true,
      user: { select: { email: true } },
      // Filtered by grantMessageImages (restrictedPhotoGrant) with the conversation's pair.
      profileImages: profileImagesRelation({ includeRestricted: true }),
    },
  },
  conversation: { select: { profileAId: true, profileBId: true } },
  attachment: true,
  images: {
    include: { image: true },
    orderBy: { image: { position: 'asc' } },
  },
} satisfies Prisma.MessageInclude

export type MessageWithSender = Prisma.MessageGetPayload<{
  include: typeof messageWithSenderInclude
}>

/**
 * Status allowlist for inbox-visible conversations. Allowlist (not denylist)
 * so a future ConversationStatus value defaults to invisible — any new state
 * must be explicitly opted into the inbox.
 */
const INBOX_VISIBLE_STATUSES = ['INITIATED', 'ACCEPTED', 'ARCHIVED'] as const

/**
 * Single source of truth for "is this conversation visible to this viewer?".
 *
 * Two arms, mutually exclusive by status:
 *
 * 1. Multi-participant active conversation: status in the allowlist AND the
 *    viewer is a participant AND there exists another participant who hasn't
 *    been blocked. The viewer-participant check is the access-control gate —
 *    it's redundant for `listConversationsForProfile` (whose outer
 *    `ConversationParticipant.findMany({ profileId })` already requires it)
 *    but load-bearing for `listMessagesForConversation`, which is callable
 *    with any conversationId by any authenticated user.
 * 2. Sender-only PENDING (single-direction quarantine): status PENDING AND the
 *    viewer is the initiator. PENDING convos by construction have only the
 *    initiator as a participant, so initiator-equality implies participation.
 *    Recipient is deliberately invisible — held messages aren't surfaced until
 *    promote.
 *
 * Both `listConversationsForProfile` and `listMessagesForConversation` route
 * through this so the visibility contract stays in one place.
 */
function inboxVisibleConversationWhere(viewerProfileId: string): Prisma.ConversationWhereInput {
  return {
    OR: [
      {
        status: { in: [...INBOX_VISIBLE_STATUSES] },
        AND: [
          { participants: { some: { profileId: viewerProfileId } } },
          {
            participants: {
              some: {
                profile: {
                  id: { not: viewerProfileId },
                  ...blocklistWhereClause(viewerProfileId),
                },
              },
            },
          },
        ],
      },
      { status: 'PENDING', initiatorProfileId: viewerProfileId },
    ],
  }
}

/**
 * Writing in an archived conversation brings it back for the sender. The
 * recipient's archived flag stands: a message doesn't undo their choice.
 */
export async function unarchiveForSender(
  tx: Prisma.TransactionClient,
  conversationId: string,
  senderProfileId: string
): Promise<void> {
  await tx.conversationParticipant.updateMany({
    where: { conversationId, profileId: senderProfileId, isArchived: true },
    data: { isArchived: false },
  })
}

export const CONVERSATION_PAGE_SIZE = 20

export type ConversationCursor = { isArchived: boolean; updatedAt: Date; conversationId: string }

export class MessageService {
  private static instance: MessageService

  private constructor() {}

  public static getInstance(): MessageService {
    if (!MessageService.instance) {
      MessageService.instance = new MessageService()
    }
    return MessageService.instance
  }

  /**
   * Retrieves a conversation summary for a given conversation and profile.
   * @param conversationId - The ID of the conversation to retrieve.
   * @param profileId - The ID of the profile to retrieve the summary for.
   * @returns A conversation participant with its summary or null if not found.
   */
  async getConversationSummary(
    conversationId: string,
    profileId: string
  ): Promise<ConversationParticipantWithConversationSummary | null> {
    return await grantSummaryImage(
      await prisma.conversationParticipant.findFirst({
        where: {
          conversationId,
          profileId,
        },
        include: conversationSummaryInclude,
      })
    )
  }

  /**
   * Retrieves a conversation summary by id, gated by inbox visibility — for
   * lookups driven by a client-supplied conversationId.
   */
  async getInboxConversationSummary(
    conversationId: string,
    profileId: string
  ): Promise<ConversationParticipantWithConversationSummary | null> {
    return await grantSummaryImage(
      await prisma.conversationParticipant.findFirst({
        where: {
          conversationId,
          profileId,
          conversation: inboxVisibleConversationWhere(profileId),
        },
        include: conversationSummaryInclude,
      })
    )
  }

  /**
   * Lists one page of conversations for a given profile, most recently active
   * first, followed by the ones the profile has archived.
   *
   * Keyset-paginated on (isArchived, conversation.updatedAt, conversationId)
   * rather than a row cursor: conversations jump to the top whenever a message arrives, and a
   * value cursor keeps the next page anchored where the previous one ended even
   * if the last row has since moved.
   * @param profileId - The ID of the profile to list conversations for.
   * @param cursor - Position of the last conversation of the previous page.
   */
  async listConversationsForProfile(profileId: string, cursor?: ConversationCursor) {
    const rows = await prisma.conversationParticipant.findMany({
      where: {
        profileId,
        conversation: inboxVisibleConversationWhere(profileId),
        ...(cursor
          ? {
              OR: [
                {
                  isArchived: cursor.isArchived,
                  conversation: { updatedAt: { lt: cursor.updatedAt } },
                },
                {
                  isArchived: cursor.isArchived,
                  conversation: { updatedAt: cursor.updatedAt },
                  conversationId: { lt: cursor.conversationId },
                },
                ...(cursor.isArchived ? [] : [{ isArchived: true }]),
              ],
            }
          : {}),
      },

      include: conversationSummaryInclude,
      orderBy: [
        { isArchived: 'asc' },
        { conversation: { updatedAt: 'desc' } },
        { conversationId: 'desc' },
      ],
      take: CONVERSATION_PAGE_SIZE + 1,
    })

    const hasMore = rows.length > CONVERSATION_PAGE_SIZE
    const conversations = await grantSummaryImages(
      hasMore ? rows.slice(0, CONVERSATION_PAGE_SIZE) : rows
    )
    const last = conversations[conversations.length - 1]
    const nextCursor: ConversationCursor | null =
      hasMore && last
        ? {
            isArchived: last.isArchived,
            updatedAt: last.conversation.updatedAt,
            conversationId: last.conversationId,
          }
        : null

    return { conversations, nextCursor, hasMore }
  }

  /**
   * Whether the profile has any inbox-visible conversation whose latest message
   * came from someone else after the profile last read it. Archived
   * conversations are muted and don't count. Covers the whole
   * inbox, independent of which pages of the conversation list were loaded.
   */
  async hasUnreadConversations(profileId: string): Promise<boolean> {
    // Prisma cannot compare lastReadAt against a related row's createdAt, so the
    // unread candidates come from SQL...
    const candidates = await prisma.$queryRaw<{ conversationId: string }[]>`
      SELECT cp."conversationId"
      FROM "ConversationParticipant" cp
      JOIN LATERAL (
        SELECT m."senderId", m."createdAt"
        FROM "Message" m
        WHERE m."conversationId" = cp."conversationId"
        ORDER BY m."createdAt" DESC
        LIMIT 1
      ) latest ON TRUE
      WHERE cp."profileId" = ${profileId}
        AND NOT cp."isArchived"
        AND latest."senderId" <> ${profileId}
        AND (cp."lastReadAt" IS NULL OR cp."lastReadAt" < latest."createdAt")
    `
    if (candidates.length === 0) return false

    // ...and visibility stays with the one predicate that defines it.
    const visible = await prisma.conversationParticipant.findFirst({
      where: {
        profileId,
        conversationId: { in: candidates.map((c) => c.conversationId) },
        conversation: inboxVisibleConversationWhere(profileId),
      },
      select: { id: true },
    })
    return visible !== null
  }

  /**
   * Lists all messages for a given conversation.
   * @param conversationId - The ID of the conversation to list messages for.
   * @returns An array of messages in the conversation, including sender profile images.
   */
  async listMessagesForConversation(
    conversationId: string,
    viewerProfileId: string,
    options?: { cursor?: string; take?: number }
  ) {
    const pageSize = options?.take ?? 10

    const messages = await prisma.message.findMany({
      where: {
        conversationId,
        conversation: inboxVisibleConversationWhere(viewerProfileId),
      },
      include: messageWithSenderInclude,
      orderBy: {
        createdAt: 'desc',
      },
      take: pageSize + 1,
      ...(options?.cursor
        ? {
            cursor: { id: options.cursor },
            skip: 1,
          }
        : {}),
    })

    const hasMore = messages.length > pageSize
    const page = hasMore ? messages.slice(0, pageSize) : messages
    const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null
    const orderedPage = await grantMessageImages([...page].reverse())

    return {
      messages: orderedPage,
      nextCursor,
      hasMore,
    }
  }

  /**
   * Marks a conversation as read
   * @param conversationId - The ID of the conversation to mark as read.
   * @param profileId - The ID of the profile marking the conversation as read.
   * @returns The updated conversation participant record.
   */
  async markConversationRead(conversationId: string, profileId: string) {
    return prisma.conversationParticipant.update({
      where: {
        profileId_conversationId: {
          profileId,
          conversationId,
        },
      },
      data: { lastReadAt: new Date() },
    })
  }

  /**
   * Archives a conversation for one participant, marking it as read.
   *
   * No-op when the conversation holds a message newer than the last one the
   * profile saw: their list is stale, and archiving would mark that
   * message as read unseen.
   * @param lastMessageAt - createdAt of the last message the profile saw, null if none.
   */
  async archiveConversation(
    conversationId: string,
    profileId: string,
    lastMessageAt: Date | null
  ): Promise<void> {
    await prisma.conversationParticipant.updateMany({
      where: {
        conversationId,
        profileId,
        conversation: {
          messages: { none: lastMessageAt ? { createdAt: { gt: lastMessageAt } } : {} },
        },
      },
      data: { isArchived: true, lastReadAt: new Date() },
    })
  }

  async isConversationArchived(conversationId: string, profileId: string): Promise<boolean> {
    const archived = await prisma.conversationParticipant.findFirst({
      where: { conversationId, profileId, isArchived: true },
      select: { id: true },
    })
    return archived !== null
  }

  async unarchiveConversation(conversationId: string, profileId: string): Promise<void> {
    await prisma.conversationParticipant.updateMany({
      where: { conversationId, profileId },
      data: { isArchived: false },
    })
  }

  /**
   * Sets conversation status to ACCEPTED when a match occurs between two profiles.
   * @param profileAId - The ID of the first profile.
   * @param profileBId - The ID of the second profile.
   * @returns The updated conversation or null if no conversation exists.
   */
  /**
   * Lookup predicate for "active conversation between this sorted pair". DISCARDED
   * tombstones are excluded — the partial unique index lets them coexist with a
   * fresh active conversation for the same pair, so every lookup that expects a
   * live row must filter them out.
   */
  private activeConversationWhere(sortedProfileAId: string, sortedProfileBId: string) {
    return {
      profileAId: sortedProfileAId,
      profileBId: sortedProfileBId,
      status: { not: 'DISCARDED' as const },
    }
  }

  async acceptConversationOnMatch(
    profileAId: string,
    profileBId: string
  ): Promise<Conversation | null> {
    const [sortedProfileAId, sortedProfileBId] = this.sortProfilePair(profileAId, profileBId)

    const existingConversation = await prisma.conversation.findFirst({
      where: this.activeConversationWhere(sortedProfileAId, sortedProfileBId),
    })

    if (!existingConversation) {
      return null
    }

    // Mutual engagement promotes both INITIATED (waiting on first reply) and
    // PENDING (held due to sender quarantine) to ACCEPTED. PENDING shares the
    // same legitimacy reasoning as the message-reply path's
    // `accept_and_promote_pending` outcome — see the decision record in
    // messaging.stateMachine.ts. BLOCKED/ARCHIVED stand: those represent the
    // recipient's explicit choice and outrank engagement signals. DISCARDED is
    // filtered upstream by activeConversationWhere.
    if (existingConversation.status !== 'INITIATED' && existingConversation.status !== 'PENDING') {
      return existingConversation
    }

    return await prisma.$transaction(async (tx) => {
      // Same composition as the accept_and_promote_pending route handler:
      // promoteConversation handles PENDING → INITIATED + recipient participant
      // insert (mirroring the trust-flag-clear path), then acceptConversationOnReply
      // takes INITIATED → ACCEPTED. Single source of truth for the participant
      // insert and the concurrent-transition status guards.
      if (existingConversation.status === 'PENDING') {
        const recipientId =
          existingConversation.profileAId === existingConversation.initiatorProfileId
            ? existingConversation.profileBId
            : existingConversation.profileAId
        if (recipientId) {
          await this.promoteConversation(tx, existingConversation.id, recipientId)
        }
      }
      await this.acceptConversationOnReply(tx, existingConversation.id)

      return await tx.conversation.findUniqueOrThrow({ where: { id: existingConversation.id } })
    })
  }

  async sendMessage(
    tx: Prisma.TransactionClient,
    convoId: string,
    senderProfileId: string,
    content: string,
    messageType: string = 'text/plain',
    attachmentData?: {
      filePath: string
      mimeType: string
      fileSize?: number
      duration?: number
    },
    imageIds?: string[]
  ): Promise<{ message: MessageWithSender; isDuplicate: boolean }> {
    const cleanContent = messageType === 'text/plain' ? content.trim() : content
    const hasImages = !!imageIds && imageIds.length > 0

    if (messageType === 'text/plain' && !cleanContent && !hasImages) {
      throw new MessagingError(MessagingErrorCodes.EMPTY_MESSAGE, 'Message content cannot be empty')
    }

    // Dedup: identical text content within 5s, text-only (attachments and image
    // attachments bypass dedup — voice messages have empty content and would
    // falsely match, and image messages are intentionally never deduped because
    // the imageIds are already proof of distinct user intent).
    if (messageType === 'text/plain' && !attachmentData && !hasImages) {
      const fiveSecondsAgo = new Date(Date.now() - 5000)
      const duplicate = await tx.message.findFirst({
        where: {
          conversationId: convoId,
          senderId: senderProfileId,
          content: cleanContent,
          messageType,
          createdAt: { gte: fiveSecondsAgo },
        },
        include: messageWithSenderInclude,
      })
      if (duplicate) return { message: await grantMessageImage(duplicate), isDuplicate: true }
    }

    const created = await tx.message.create({
      data: {
        conversationId: convoId,
        senderId: senderProfileId,
        content: cleanContent,
        messageType,
        ...(attachmentData && { attachment: { create: attachmentData } }),
      },
      include: messageWithSenderInclude,
    })

    // Attach images after create (rather than nested under it) so the attach
    // step can throw and roll back the entire transaction if any imageId is
    // foreign/missing/already-attached. Re-fetch only in that branch — the
    // text/voice fast path returns the original create result unchanged.
    let message: MessageWithSender = created
    if (hasImages) {
      await ImageService.getInstance().attachManyToMessageTx(
        tx,
        imageIds!,
        created.id,
        senderProfileId
      )
      message = await tx.message.findUniqueOrThrow({
        where: { id: created.id },
        include: messageWithSenderInclude,
      })
    }

    await unarchiveForSender(tx, convoId, senderProfileId)

    // Bump parent conversation so inbox ordering (listConversationsForProfile
    // orders by updatedAt DESC) reflects the new activity. Prisma @updatedAt
    // only fires on direct updates, so creating a Message row is not enough.
    await tx.conversation.update({
      where: { id: convoId },
      data: { updatedAt: new Date() },
    })

    return { message: await grantMessageImage(message), isDuplicate: false }
  }

  /**
   * Replaces the text of the editor's own message. Only the latest message of
   * the conversation can be edited — once anyone has written after it, it is
   * part of the history. Text messages only: voice and image messages keep
   * their content.
   *
   * Edits are not activity: the conversation keeps its updatedAt (no inbox
   * re-ordering) and the message keeps its createdAt (no unread change).
   */
  async editMessage(
    tx: Prisma.TransactionClient,
    messageId: string,
    editorProfileId: string,
    content: string
  ): Promise<{
    message: MessageWithSender
    conversation: Pick<Conversation, 'status' | 'profileAId' | 'profileBId'>
  }> {
    const target = await tx.message.findFirst({
      where: {
        id: messageId,
        senderId: editorProfileId,
        conversation: inboxVisibleConversationWhere(editorProfileId),
      },
      select: {
        conversationId: true,
        messageType: true,
        attachment: { select: { id: true } },
        _count: { select: { images: true } },
        conversation: { select: { status: true, profileAId: true, profileBId: true } },
      },
    })
    if (!target) {
      throw new MessagingError(MessagingErrorCodes.MESSAGE_NOT_FOUND, 'Message not found')
    }
    if (target.messageType !== 'text/plain' || target.attachment || target._count.images > 0) {
      throw new MessagingError(
        MessagingErrorCodes.MESSAGE_NOT_EDITABLE,
        'Only text messages can be edited'
      )
    }

    const cleanContent = content.trim()
    if (!cleanContent) {
      throw new MessagingError(MessagingErrorCodes.EMPTY_MESSAGE, 'Message content cannot be empty')
    }

    // Serialize against sendMessage, which updates this row in the same
    // transaction that inserts a reply: a reply committed before the lock is
    // granted is visible to the latest-message check below.
    await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${target.conversationId} FOR UPDATE`

    const latest = await tx.message.findFirst({
      where: { conversationId: target.conversationId },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })
    if (latest?.id !== messageId) {
      throw new MessagingError(
        MessagingErrorCodes.MESSAGE_NOT_EDITABLE,
        'Only the latest message can be edited'
      )
    }

    const message = await tx.message.update({
      where: { id: messageId },
      data: { content: cleanContent, editedAt: new Date() },
      include: messageWithSenderInclude,
    })

    return { message: await grantMessageImage(message), conversation: target.conversation }
  }

  async sendWelcomeMessage(recipientProfileId: string, locale: string) {
    const senderId = appConfig.ADMIN_PROFILE_ID
    if (!senderId) return
    // Only send when a template exists for the recipient's exact locale. We deliberately
    // do not fall back to another language: a welcome in the wrong language is worse
    // than no welcome at all.
    const template = await prisma.messageTemplate.findUnique({
      where: { type_locale: { type: 'welcome', locale } },
    })
    if (!template) return
    const content = simpleMarkdownToHtml(template.content)
    return await prisma.$transaction(async (tx) => {
      const { convo, wasCreated } = await this.resolveConversation(tx, senderId, recipientProfileId)
      // System welcome sender is never quarantined — hardcode `false`. NOT an admin
      // broadcast either: if a welcome already exists, we want the 'blocked' outcome
      // so the early-return below skips silently.
      const outcome = computeSendOutcome(convo, wasCreated, senderId, false, false)
      // If the welcome sender already has an INITIATED convo with this recipient
      // (own pending invite) or anything BLOCKED, skip silently — we never want
      // the welcome flow to enforce state-machine transitions or duplicate sends.
      if (outcome === 'blocked') return
      if (outcome === 'accepted_on_reply') {
        await this.acceptConversationOnReply(tx, convo.id)
      }
      await this.sendMessage(tx, convo.id, senderId, content, 'text/plain')
    })
  }

  async hasMutualLike(
    profileAId: string,
    profileBId: string,
    tx: Prisma.TransactionClient | typeof prisma = prisma
  ): Promise<boolean> {
    const count = await tx.likedProfile.count({
      where: {
        OR: [
          { fromId: profileAId, toId: profileBId },
          { fromId: profileBId, toId: profileAId },
        ],
      },
    })
    return count === 2
  }

  /**
   * Looks up an existing active conversation between the viewer and a partner
   * profile, returning the same shape as `getConversationSummary` so the route
   * mapper produces an identical ConversationSummary. DISCARDED tombstones are
   * excluded via `activeConversationWhere`. Used by the resolve-or-draft
   * endpoint to decide between "return persisted" and "synthesize draft".
   */
  async findConversationSummaryByPartner(
    viewerProfileId: string,
    partnerProfileId: string
  ): Promise<ConversationParticipantWithConversationSummary | null> {
    const [profileAId, profileBId] = this.sortProfilePair(viewerProfileId, partnerProfileId)
    return await grantSummaryImage(
      await prisma.conversationParticipant.findFirst({
        where: {
          profileId: viewerProfileId,
          conversation: this.activeConversationWhere(profileAId, profileBId),
        },
        include: conversationSummaryInclude,
      })
    )
  }

  async resolveConversation(
    tx: Prisma.TransactionClient,
    senderProfileId: string,
    recipientProfileId: string,
    opts: { createAsPending?: boolean } = {}
  ): Promise<{ convo: Conversation; wasCreated: boolean }> {
    // Every send path creates its conversation here, so this is where the
    // pair is guaranteed to be two different profiles.
    if (senderProfileId === recipientProfileId) {
      throw new MessagingError(
        MessagingErrorCodes.SELF_CONVERSATION,
        'Cannot send a message to yourself'
      )
    }
    const [profileAId, profileBId] = this.sortProfilePair(senderProfileId, recipientProfileId)

    const existing = await tx.conversation.findFirst({
      where: this.activeConversationWhere(profileAId, profileBId),
    })

    if (existing) return { convo: existing, wasCreated: false }

    const isMutualMatch = await this.hasMutualLike(profileAId, profileBId, tx)
    let status: 'PENDING' | 'INITIATED' | 'ACCEPTED'
    let participants
    if (opts.createAsPending && !isMutualMatch) {
      // Sender only; recipient added on promote.
      status = 'PENDING'
      participants = { create: [{ profileId: senderProfileId }] }
    } else if (opts.createAsPending && isMutualMatch) {
      // Mutual-match quarantine bypass: the recipient's prior like is opt-in to
      // contact, so the message is delivered as INITIATED instead of being held
      // PENDING. Stops short of ACCEPTED — that still requires an actual reply.
      status = 'INITIATED'
      participants = { create: [{ profileId: profileAId }, { profileId: profileBId }] }
    } else {
      status = isMutualMatch ? 'ACCEPTED' : 'INITIATED'
      participants = { create: [{ profileId: profileAId }, { profileId: profileBId }] }
    }

    try {
      const created = await tx.conversation.create({
        data: {
          status,
          initiatorProfileId: senderProfileId,
          profileAId,
          profileBId,
          participants,
        },
      })
      // Without lockMatchQueue, so a send never holds it. An entry that a
      // concurrent sync inserts, or a simultaneous smile reopens, can stay open;
      // the nightly sync closes it.
      await closePair(tx, profileAId, profileBId)
      return { convo: created, wasCreated: true }
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err
      // Concurrent creation won the race — re-query and return the existing row.
      const existingAfterRace = await tx.conversation.findFirst({
        where: this.activeConversationWhere(profileAId, profileBId),
      })
      if (!existingAfterRace) {
        // P2002 without a row visible to this tx would indicate a real invariant breach.
        throw err
      }
      return { convo: existingAfterRace, wasCreated: false }
    }
  }

  /**
   * Best-effort PENDING → INITIATED promotion plus the missing participant row, atomic
   * with the caller's tx. Returns whether this call performed the transition.
   * count===0 is a silent no-op (returns false): the row was already promoted by
   * a peer, transitioned to a terminal/blocked state (recipient blocked, admin
   * moderation, etc.), or never existed — in every case the caller's intent is already
   * satisfied or the row should not be revived, so skipping the participant insert is
   * the right behavior.
   *
   * createMany + skipDuplicates keeps participant insertion idempotent under worker
   * re-runs and route races (otherwise P2002 on @@unique([profileId, conversationId])).
   * Genuine read-write conflicts surface as 40001 at the outer SERIALIZABLE commit and
   * are handled by BullMQ retry — not by exceptions here.
   */
  async promoteConversation(
    tx: Prisma.TransactionClient,
    conversationId: string,
    missingParticipantId: string
  ): Promise<boolean> {
    const { count } = await tx.conversation.updateMany({
      where: { id: conversationId, status: 'PENDING' },
      data: { status: 'INITIATED', updatedAt: new Date() },
    })

    if (count === 0) {
      return false
    }

    await tx.conversationParticipant.createMany({
      data: [{ conversationId, profileId: missingParticipantId }],
      skipDuplicates: true,
    })
    return true
  }

  async acceptConversationOnReply(tx: Prisma.TransactionClient, convoId: string): Promise<void> {
    // Best-effort INITIATED → ACCEPTED. The status predicate makes a concurrent
    // BLOCKED/DISCARDED/ACCEPTED winner a silent no-op rather than a clobber:
    // under READ COMMITTED the where-clause is evaluated at write time, so if
    // another tx already moved the row off INITIATED the count comes back 0
    // and we leave their state alone.
    await tx.conversation.updateMany({
      where: { id: convoId, status: 'INITIATED' },
      data: { status: 'ACCEPTED', updatedAt: new Date() },
    })
  }

  /**
   * Sorts a pair of profile IDs in a consistent order.
   * @param a
   * @param b
   * @returns
   */
  sortProfilePair(a: string, b: string): [string, string] {
    return a < b ? [a, b] : [b, a]
  }
}

export type SendMessageSuccessResponse = {
  conversation: ConversationParticipantWithConversationSummary
  message: MessageWithSender
}

export type SendMessageErrorResponse = {
  success: false
  error: string
}

/*
Checks if the sender is allowed to reply to a conversation.
| Condition                                          | Allow?                   |
| -------------------------------------------------- | ------------------------ |
| status = `ACCEPTED`                                | ✅ Yes                    |
| status = `INITIATED`, sender ≠ initiator           | ✅ Yes                    |
| status = `INITIATED`, recipient = system profile   | ✅ Yes (see canFollowUp)  |
| status = `INITIATED`, sender = initiator           | ❌ No (already initiated) |
| status = `INITIATED`, initiatorProfileId = null     | ❌ No (deleted account)   |
| status = `BLOCKED` / `ARCHIVED` / anything else    | ❌ No                     |
*/
export function canSendMessageInConversation(
  conversation: Pick<
    Conversation,
    'status' | 'initiatorProfileId' | 'profileAId' | 'profileBId'
  > | null,
  senderProfileId: string
): boolean {
  if (!conversation) return true // no conversation yet → allowed to start one

  const recipientProfileId =
    conversation.profileAId === senderProfileId ? conversation.profileBId : conversation.profileAId

  return (
    conversation.status === 'ACCEPTED' ||
    (conversation.status === 'INITIATED' &&
      conversation.initiatorProfileId != null &&
      (conversation.initiatorProfileId !== senderProfileId ||
        recipientProfileId === appConfig.ADMIN_PROFILE_ID))
  )
}

/** Welcome messages are stored as plain text; markdown rendering happens on the frontend. */
export function simpleMarkdownToHtml(input: string): string {
  return input
}
