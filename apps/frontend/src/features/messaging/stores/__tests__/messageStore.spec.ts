import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type {
  ConversationSummary,
  IncomingMessageDTO,
  MessageDTO,
} from '@zod/messaging/messaging.dto'

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}))

const mockBus = vi.hoisted(() => ({
  on: vi.fn(),
  off: vi.fn(),
  emit: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  api: mockApi,
  safeApiCall: async <T>(fn: () => Promise<T>) => fn(),
}))

vi.mock('@/lib/bus', () => ({
  bus: mockBus,
}))

import { useMessageStore } from '../messageStore'

function makeConvo(conversationId: string, partnerName: string): ConversationSummary {
  return {
    id: `participant-${conversationId}`,
    profileId: 'profile-1',
    conversationId,
    lastReadAt: new Date('2024-01-01'),
    isMuted: false,
    isArchived: false,
    isDraft: false,
    canReply: false,
    isCallable: true,
    myIsCallable: true,
    isAdminInitiator: false,
    conversation: {
      id: conversationId,
      updatedAt: new Date('2024-01-01'),
      createdAt: new Date('2024-01-01'),
    },
    partnerProfile: {
      id: `partner-${conversationId}`,
      publicName: partnerName,
      profileImages: [],
    },
    lastMessage: null,
  }
}

describe('messageStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  describe('handleIncomingMessage', () => {
    it('updates canReply to true when receiving a message (fixes My turn/Their turn bug)', async () => {
      const store = useMessageStore()

      // Setup: conversation exists in store with canReply = false (initiated by current user)
      const existingConvo: ConversationSummary = {
        id: 'participant-1',
        profileId: 'profile-1',
        conversationId: 'convo-1',
        lastReadAt: new Date('2024-01-01'),
        isMuted: false,
        isArchived: false,
        isDraft: false,
        canReply: false, // User initiated, waiting for reply
        isCallable: true,
        myIsCallable: true,
        isAdminInitiator: false,
        conversation: {
          id: 'convo-1',
          updatedAt: new Date('2024-01-01'),
          createdAt: new Date('2024-01-01'),
        },
        partnerProfile: {
          id: 'partner-profile-1',
          publicName: 'Partner',
          profileImages: [],
        },
        lastMessage: {
          content: 'Initial message',
          messageType: 'text/html',
          createdAt: new Date('2024-01-01'),
          isMine: true, // User sent this
        },
      }
      store.conversations = [existingConvo]

      // Incoming message from partner
      const incomingMessage: IncomingMessageDTO = {
        isArchived: false,
        id: 'msg-2',
        conversationId: 'convo-1',
        senderId: 'partner-profile-1',
        content: 'Reply from partner',
        messageType: 'text/html',
        createdAt: new Date('2024-01-02'),
        editedAt: null,
        isMine: false,
        images: [],
        sender: {
          id: 'partner-profile-1',
          publicName: 'Partner',
          profileImages: [],
        },
      }

      // Act: handle incoming message
      await store.handleIncomingMessage(incomingMessage)

      // Assert: canReply should now be true (conversation accepted)
      expect(store.conversations[0]!.canReply).toBe(true)
      expect(store.conversations[0]!.lastMessage?.isMine).toBe(false)
      expect(store.conversations[0]!.lastMessage?.content).toBe('Reply from partner')
    })

    it('moves conversation to top of list when receiving message', async () => {
      const store = useMessageStore()

      const convo1: ConversationSummary = {
        id: 'participant-1',
        profileId: 'profile-1',
        conversationId: 'convo-1',
        lastReadAt: new Date('2024-01-01'),
        isMuted: false,
        isArchived: false,
        isDraft: false,
        canReply: true,
        isCallable: true,
        myIsCallable: true,
        isAdminInitiator: false,
        conversation: {
          id: 'convo-1',
          updatedAt: new Date('2024-01-01'),
          createdAt: new Date('2024-01-01'),
        },
        partnerProfile: {
          id: 'partner-1',
          publicName: 'Partner 1',
          profileImages: [],
        },
        lastMessage: null,
      }

      const convo2: ConversationSummary = {
        id: 'participant-2',
        profileId: 'profile-1',
        conversationId: 'convo-2',
        lastReadAt: new Date('2024-01-02'),
        isMuted: false,
        isArchived: false,
        isDraft: false,
        canReply: true,
        isCallable: true,
        myIsCallable: true,
        isAdminInitiator: false,
        conversation: {
          id: 'convo-2',
          updatedAt: new Date('2024-01-02'),
          createdAt: new Date('2024-01-02'),
        },
        partnerProfile: {
          id: 'partner-2',
          publicName: 'Partner 2',
          profileImages: [],
        },
        lastMessage: null,
      }

      store.conversations = [convo1, convo2]

      const incomingMessage: IncomingMessageDTO = {
        isArchived: false,
        id: 'msg-1',
        conversationId: 'convo-2',
        senderId: 'partner-2',
        content: 'New message',
        messageType: 'text/html',
        createdAt: new Date('2024-01-03'),
        editedAt: null,
        isMine: false,
        images: [],
        sender: {
          id: 'partner-2',
          publicName: 'Partner 2',
          profileImages: [],
        },
      }

      await store.handleIncomingMessage(incomingMessage)

      // convo-2 should now be at the top
      expect(store.conversations[0]!.conversationId).toBe('convo-2')
      expect(store.conversations[1]!.conversationId).toBe('convo-1')
    })

    it('emits notification for non-active conversation when suppressMessageNotifications is false', async () => {
      const store = useMessageStore()
      store.suppressMessageNotifications = false

      const convo: ConversationSummary = {
        id: 'participant-1',
        profileId: 'profile-1',
        conversationId: 'convo-1',
        lastReadAt: new Date('2024-01-01'),
        isMuted: false,
        isArchived: false,
        isDraft: false,
        canReply: true,
        isCallable: true,
        myIsCallable: true,
        isAdminInitiator: false,
        conversation: {
          id: 'convo-1',
          updatedAt: new Date('2024-01-01'),
          createdAt: new Date('2024-01-01'),
        },
        partnerProfile: {
          id: 'partner-1',
          publicName: 'Partner',
          profileImages: [],
        },
        lastMessage: null,
      }
      store.conversations = [convo]
      store.activeConversation = null

      const incomingMessage: IncomingMessageDTO = {
        isArchived: false,
        id: 'msg-1',
        conversationId: 'convo-1',
        senderId: 'partner-1',
        content: 'Hello',
        messageType: 'text/html',
        createdAt: new Date('2024-01-02'),
        editedAt: null,
        isMine: false,
        images: [],
        sender: {
          id: 'partner-1',
          publicName: 'Partner',
          profileImages: [],
        },
      }

      await store.handleIncomingMessage(incomingMessage)

      expect(mockBus.emit).toHaveBeenCalledWith('notification:new_message', incomingMessage)
    })

    it('does not emit notification when suppressMessageNotifications is true', async () => {
      const store = useMessageStore()
      store.suppressMessageNotifications = true

      const convo: ConversationSummary = {
        id: 'participant-1',
        profileId: 'profile-1',
        conversationId: 'convo-1',
        lastReadAt: new Date('2024-01-01'),
        isMuted: false,
        isArchived: false,
        isDraft: false,
        canReply: true,
        isCallable: true,
        myIsCallable: true,
        isAdminInitiator: false,
        conversation: {
          id: 'convo-1',
          updatedAt: new Date('2024-01-01'),
          createdAt: new Date('2024-01-01'),
        },
        partnerProfile: {
          id: 'partner-1',
          publicName: 'Partner',
          profileImages: [],
        },
        lastMessage: null,
      }
      store.conversations = [convo]
      store.activeConversation = null

      const incomingMessage: IncomingMessageDTO = {
        isArchived: false,
        id: 'msg-1',
        conversationId: 'convo-1',
        senderId: 'partner-1',
        content: 'Hello',
        messageType: 'text/html',
        createdAt: new Date('2024-01-02'),
        editedAt: null,
        isMine: false,
        images: [],
        sender: {
          id: 'partner-1',
          publicName: 'Partner',
          profileImages: [],
        },
      }

      await store.handleIncomingMessage(incomingMessage)

      expect(mockBus.emit).not.toHaveBeenCalledWith('notification:new_message', incomingMessage)
    })
  })
})

describe('bumpConversation', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('moves an existing conversation to the top of the list', () => {
    const store = useMessageStore()
    const convo1 = makeConvo('convo-1', 'Partner 1')
    const convo2 = makeConvo('convo-2', 'Partner 2')
    store.conversations = [convo1, convo2]

    const updatedConvo2: ConversationSummary = { ...convo2, canReply: true }
    store.bumpConversation(updatedConvo2)

    expect(store.conversations).toHaveLength(2)
    expect(store.conversations[0]!.conversationId).toBe('convo-2')
    expect(store.conversations[1]!.conversationId).toBe('convo-1')
  })

  it('replaces the open conversation summary, so a reply unlocks its composer', () => {
    const store = useMessageStore()
    const convo = makeConvo('convo-1', 'Partner 1')
    store.conversations = [convo]
    store.activeConversation = convo

    store.bumpConversation({ ...convo, canReply: true })

    expect(store.activeConversation!.canReply).toBe(true)
  })

  it('leaves the open conversation alone when another one is bumped', () => {
    const store = useMessageStore()
    const open = makeConvo('convo-1', 'Partner 1')
    store.activeConversation = open

    store.bumpConversation(makeConvo('convo-2', 'Partner 2'))

    expect(store.activeConversation!.conversationId).toBe('convo-1')
  })

  it('adds a new conversation to the top if not already present', () => {
    const store = useMessageStore()
    const convo1 = makeConvo('convo-1', 'Partner 1')
    store.conversations = [convo1]

    const newConvo = makeConvo('convo-new', 'New Partner')
    store.bumpConversation(newConvo)

    expect(store.conversations).toHaveLength(2)
    expect(store.conversations[0]!.conversationId).toBe('convo-new')
  })
})

describe('appendMessageIfNew', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('appends a message that does not exist yet', () => {
    const store = useMessageStore()
    store.messages = [{ id: 'msg-1' } as MessageDTO]

    store.appendMessageIfNew({ id: 'msg-2' } as MessageDTO)

    expect(store.messages.map((m) => m.id)).toEqual(['msg-1', 'msg-2'])
  })

  it('does not append a duplicate message', () => {
    const store = useMessageStore()
    store.messages = [{ id: 'msg-1' } as MessageDTO]

    store.appendMessageIfNew({ id: 'msg-1' } as MessageDTO)

    expect(store.messages).toHaveLength(1)
  })
})

describe('sendMessage', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('sends a text message and bumps conversation to top', async () => {
    const store = useMessageStore()
    const otherConvo = makeConvo('convo-other', 'Other')
    const convo = makeConvo('convo-1', 'Partner')
    store.conversations = [otherConvo, convo]
    store.activeConversation = convo

    mockApi.post.mockResolvedValue({
      data: {
        success: true,
        conversation: { ...convo, lastMessage: { id: 'msg-1', content: 'Hello' } },
        message: { id: 'msg-1', conversationId: 'convo-1', content: 'Hello' },
      },
    })

    const result = await store.sendMessage('partner-convo-1', 'Hello')

    expect(result).toEqual({ success: true, data: expect.objectContaining({ id: 'msg-1' }) })
    // convo-1 was at index 1, should now be bumped to index 0
    expect(store.conversations[0]!.conversationId).toBe('convo-1')
    expect(store.conversations[1]!.conversationId).toBe('convo-other')
    expect(store.messages.map((m) => m.id)).toContain('msg-1')
    expect(store.isSending).toBe(false)
    expect(mockBus.emit).toHaveBeenCalledWith('message:sent', { recipientId: 'partner-convo-1' })
  })

  it('returns StoreError when message is null in response', async () => {
    const store = useMessageStore()
    const convo = makeConvo('convo-1', 'Partner')

    mockApi.post.mockResolvedValue({
      data: {
        success: true,
        conversation: convo,
        message: null,
      },
    })

    const result = await store.sendMessage('partner-convo-1', 'Hello')

    expect(result).toMatchObject({ success: false })
  })
})

describe('sendHelpRequest', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('posts the message and adds the conversation to the inbox', async () => {
    const store = useMessageStore()
    mockApi.post.mockResolvedValue({
      data: {
        success: true,
        conversation: makeConvo('convo-help', 'Admin'),
        message: { id: 'msg-1', conversationId: 'convo-help', content: 'Stuck' },
      },
    })

    const result = await store.sendHelpRequest('Stuck')

    expect(mockApi.post).toHaveBeenCalledWith('/messages/help', { content: 'Stuck' })
    expect(result.success).toBe(true)
    expect(store.conversations[0]!.conversationId).toBe('convo-help')
  })

  it('returns a StoreError when the request fails', async () => {
    mockApi.post.mockRejectedValue(new Error('down'))
    expect(await useMessageStore().sendHelpRequest('Stuck')).toMatchObject({ success: false })
  })
})

describe('sendVoiceMessage', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('sends a voice message via FormData and bumps conversation', async () => {
    const store = useMessageStore()
    const convo = makeConvo('convo-1', 'Partner')
    store.conversations = [convo]
    store.activeConversation = convo

    mockApi.post.mockResolvedValue({
      data: {
        success: true,
        conversation: { ...convo, lastMessage: { id: 'voice-1' } },
        message: { id: 'voice-1', conversationId: 'convo-1', content: '' },
      },
    })

    const blob = new Blob(['audio'], { type: 'audio/webm' })
    const result = await store.sendVoiceMessage('partner-convo-1', blob, 5)

    expect(result).toEqual({ success: true, data: expect.objectContaining({ id: 'voice-1' }) })
    expect(mockApi.post).toHaveBeenCalledWith('/messages/voice', expect.any(FormData))
    expect(store.isSending).toBe(false)
  })
})

describe('setActiveConversationById', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('fetches conversations first when store is not initialized (cold-start deep-link)', async () => {
    const store = useMessageStore()
    const convo = makeConvo('convo-1', 'Alice')

    mockApi.get.mockResolvedValue({
      data: { success: true, conversations: [convo] },
    })

    expect(store.initialized).toBe(false)
    await store.setActiveConversationById('convo-1')

    expect(mockApi.get).toHaveBeenCalledWith('/messages/conversations')
    expect(store.activeConversation?.conversationId).toBe('convo-1')
  })

  it('does not fetch conversations again when already initialized', async () => {
    const store = useMessageStore()
    const convo = makeConvo('convo-1', 'Alice')
    store.conversations = [convo]
    store.initialized = true

    mockApi.get.mockResolvedValue({
      data: { success: true, messages: [], nextCursor: null, hasMore: false },
    })

    await store.setActiveConversationById('convo-1')

    expect(mockApi.get).not.toHaveBeenCalledWith('/messages/conversations')
    expect(store.activeConversation?.conversationId).toBe('convo-1')
  })

  it('clears activeConversation when id not found after fetch', async () => {
    const store = useMessageStore()

    mockApi.get.mockImplementation((url: string) =>
      url === '/messages/conversations'
        ? Promise.resolve({ data: { success: true, conversations: [] } })
        : Promise.reject(
            Object.assign(new Error('Not Found'), {
              isAxiosError: true,
              response: {
                status: 404,
                data: { success: false, message: 'Conversation not found' },
              },
            })
          )
    )

    await store.setActiveConversationById('nonexistent')

    expect(store.activeConversation).toBeNull()
    expect(store.messages).toEqual([])
  })
  it('keeps the newer conversation when an older, slower load finishes last', async () => {
    const store = useMessageStore()
    const convoB = makeConvo('convo-b', 'Bea')
    store.conversations = [convoB]
    store.initialized = true

    // A is past the loaded pages, so it is fetched on its own, slowly.
    let finishA!: (v: unknown) => void
    mockApi.get.mockImplementation((url: string) => {
      if (url === '/messages/conversations/convo-a') {
        return new Promise((resolve) => (finishA = resolve))
      }
      const messages = url === '/messages/convo-b' ? [{ id: 'm-b' }] : [{ id: 'm-a' }]
      return Promise.resolve({
        data: { success: true, messages, nextCursor: null, hasMore: false },
      })
    })

    const loadA = store.setActiveConversationById('convo-a')
    await store.setActiveConversationById('convo-b')
    finishA({ data: { success: true, conversation: makeConvo('convo-a', 'Anna') } })
    await loadA

    expect(store.activeConversation?.conversationId).toBe('convo-b')
    expect(store.messages.map((m) => m.id)).toEqual(['m-b'])
  })

  it('returns the HTTP status when the conversation cannot be loaded', async () => {
    const store = useMessageStore()
    store.initialized = true
    mockApi.get.mockRejectedValue(
      Object.assign(new Error('Not Found'), {
        isAxiosError: true,
        response: { status: 404, data: { success: false, message: 'Conversation not found' } },
      })
    )

    const res = await store.setActiveConversationById('gone')

    expect(res).toMatchObject({ success: false, status: 404 })
  })

  it('fails when the summary loads but the first message page does not', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('convo-1', 'Alice')]
    store.initialized = true
    mockApi.get.mockRejectedValue(
      Object.assign(new Error('Server Error'), {
        isAxiosError: true,
        response: { status: 500, data: { success: false, message: 'Internal error' } },
      })
    )

    const res = await store.setActiveConversationById('convo-1')

    expect(mockApi.get).toHaveBeenCalledWith('/messages/convo-1', expect.anything())
    expect(res).toMatchObject({ success: false, status: 500 })
    expect(store.messages).toEqual([])
  })
})

describe('fetchMessagesForConversation', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('drops a page that arrives after another conversation was opened', async () => {
    const store = useMessageStore()
    store.activeConversation = makeConvo('convo-b', 'Bea')
    store.messages = [{ id: 'm-b' } as any]
    mockApi.get.mockResolvedValue({
      data: { success: true, messages: [{ id: 'm-a' }], nextCursor: null, hasMore: false },
    })

    const result = await store.fetchMessagesForConversation('convo-a', { append: true })

    expect(result).toEqual({ success: true, data: [] })
    expect(store.messages.map((m) => m.id)).toEqual(['m-b'])
  })
})

describe('resetActiveConversation', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  // Regression: opening a draft right after viewing another thread used to
  // render the previous thread's messages because reset only nulled
  // activeConversation. All per-thread state now resets together.
  it('clears messages and pagination state along with activeConversation', () => {
    const store = useMessageStore()
    store.activeConversation = makeConvo('convo-1', 'Alice')
    store.messages = [{ id: 'm1' } as any]
    store.messageCursor = 'cursor-1'
    store.hasMoreMessages = true
    store.isLoadingMoreMessages = true

    store.resetActiveConversation()

    expect(store.activeConversation).toBeNull()
    expect(store.messages).toEqual([])
    expect(store.messageCursor).toBeNull()
    expect(store.hasMoreMessages).toBe(false)
    expect(store.isLoadingMoreMessages).toBe(false)
  })
})

describe('teardown', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('resets all state to initial values and unsubscribes from bus', () => {
    const store = useMessageStore()

    // Dirty the store
    store.conversations = [makeConvo('convo-1', 'Partner')]
    store.messages = [{ id: 'msg-1' } as MessageDTO]
    store.activeConversation = makeConvo('convo-1', 'Partner')
    store.hasUnreadMessages = true
    store.initialized = true
    store.suppressMessageNotifications = true
    store.isSending = true
    store.isLoading = true
    store.error = { success: false, message: 'err' }
    store.messageCursor = 'cursor'
    store.hasMoreMessages = true
    store.isLoadingMoreMessages = true

    store.teardown()

    // All state should be back to initial values
    expect(store.conversations).toEqual([])
    expect(store.messages).toEqual([])
    expect(store.activeConversation).toBeNull()
    expect(store.hasUnreadMessages).toBe(false)
    expect(store.initialized).toBe(false)
    expect(store.suppressMessageNotifications).toBe(false)
    expect(store.isSending).toBe(false)
    expect(store.isLoading).toBe(false)
    expect(store.error).toBeNull()
    expect(store.messageCursor).toBeNull()
    expect(store.hasMoreMessages).toBe(false)
    expect(store.isLoadingMoreMessages).toBe(false)

    // Bus listeners should be removed
    expect(mockBus.off).toHaveBeenCalledWith('ws:new_message', store.handleIncomingMessage)
    expect(mockBus.off).toHaveBeenCalledWith('ws:message_updated', store.handleMessageUpdated)
    expect(mockBus.off).toHaveBeenCalledWith('profile:blocked', store.handleProfileBlocked)
  })
})

describe('profile:blocked listener', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('registers profile:blocked on initialize and unregisters on teardown', async () => {
    const store = useMessageStore()

    mockApi.get.mockResolvedValue({ data: { success: true, conversations: [] } })
    await store.initialize()

    expect(mockBus.on).toHaveBeenCalledWith('profile:blocked', store.handleProfileBlocked)

    store.teardown()

    expect(mockBus.off).toHaveBeenCalledWith('profile:blocked', store.handleProfileBlocked)
  })

  it('fetches conversations when profile:blocked fires', async () => {
    const store = useMessageStore()

    mockApi.get.mockResolvedValue({
      data: { success: true, conversations: [makeConvo('c1', 'Alice')] },
    })
    await store.handleProfileBlocked()

    expect(mockApi.get).toHaveBeenCalledWith('/messages/conversations')
    expect(store.conversations[0]!.conversationId).toBe('c1')
  })
})

describe('fetchMessagesForConversation pagination', () => {
  it('loads latest 10 messages and stores cursor metadata', async () => {
    const store = useMessageStore()
    store.activeConversation = { conversationId: 'convo-1' } as ConversationSummary
    mockApi.get.mockResolvedValue({
      data: {
        success: true,
        messages: [{ id: 'm1' }, { id: 'm2' }],
        nextCursor: 'm1',
        hasMore: true,
      },
    })

    await store.fetchMessagesForConversation('convo-1')

    expect(mockApi.get).toHaveBeenCalledWith('/messages/convo-1', {
      params: { take: 10 },
    })
    expect(store.messages.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(store.messageCursor).toBe('m1')
    expect(store.hasMoreMessages).toBe(true)
  })

  it('prepends older messages when loading more', async () => {
    const store = useMessageStore()
    store.activeConversation = { conversationId: 'convo-1' } as ConversationSummary
    store.messages = [{ id: 'm3' }, { id: 'm4' }] as MessageDTO[]
    store.hasMoreMessages = true
    store.messageCursor = 'm3'

    mockApi.get.mockResolvedValue({
      data: {
        success: true,
        messages: [{ id: 'm1' }, { id: 'm2' }],
        nextCursor: null,
        hasMore: false,
      },
    })

    await store.fetchOlderMessages()

    expect(store.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4'])
    expect(store.hasMoreMessages).toBe(false)
  })
})

describe('resolveConversationByProfile', () => {
  it('returns persisted conversation summary when one exists', async () => {
    const store = useMessageStore()
    const persisted = makeConvo('c1', 'Partner')
    mockApi.get.mockResolvedValue({
      data: { success: true, conversation: persisted },
    })

    const res = await store.resolveConversationByProfile('p2')

    expect(mockApi.get).toHaveBeenCalledWith('/messages/conversations/by-profile/p2')
    expect(res.success).toBe(true)
    expect(res.success && res.data?.isDraft).toBe(false)
    expect(res.success && (res.data as ConversationSummary).conversationId).toBe('c1')
  })

  it('returns draft summary when no conversation exists yet', async () => {
    const store = useMessageStore()
    const draft = {
      isDraft: true as const,
      partnerProfile: {
        id: 'p2',
        publicName: 'Partner',
        profileImages: [],
      },
      canReply: true,
      isCallable: true,
      myIsCallable: true,
    }
    mockApi.get.mockResolvedValue({
      data: { success: true, conversation: draft },
    })

    const res = await store.resolveConversationByProfile('p2')

    expect(res.success).toBe(true)
    expect(res.success && res.data?.isDraft).toBe(true)
  })

  it('does NOT mutate this.conversations on success', async () => {
    const store = useMessageStore()
    store.conversations = []
    mockApi.get.mockResolvedValue({
      data: { success: true, conversation: makeConvo('c1', 'Partner') },
    })

    await store.resolveConversationByProfile('p2')

    // Persisted resolves are read-only — they don't mass-update the inbox list.
    // Drafts likewise must never enter the list (they're not real conversations).
    expect(store.conversations).toHaveLength(0)
  })

  it('returns store error when the API call fails', async () => {
    const store = useMessageStore()
    mockApi.get.mockRejectedValue(new Error('forbidden'))

    const res = await store.resolveConversationByProfile('p2')

    expect(res.success).toBe(false)
  })
})

describe('conversation list pagination', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('fetchConversations loads the first page and stores the cursor', async () => {
    const store = useMessageStore()
    mockApi.get.mockResolvedValue({
      data: {
        success: true,
        conversations: [makeConvo('c1', 'Alice')],
        nextCursor: 'cursor-1',
        hasMore: true,
      },
    })

    await store.fetchConversations()

    expect(mockApi.get).toHaveBeenCalledWith('/messages/conversations')
    expect(store.conversations.map((c) => c.conversationId)).toEqual(['c1'])
    expect(store.conversationCursor).toBe('cursor-1')
    expect(store.hasMoreConversations).toBe(true)
  })

  it('fetchMoreConversations appends the next page, skipping already loaded conversations', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice'), makeConvo('c2', 'Bob')]
    store.conversationCursor = 'cursor-1'
    store.hasMoreConversations = true
    mockApi.get.mockResolvedValue({
      data: {
        success: true,
        conversations: [makeConvo('c2', 'Bob'), makeConvo('c3', 'Carol')],
        nextCursor: null,
        hasMore: false,
      },
    })

    await store.fetchMoreConversations()

    expect(mockApi.get).toHaveBeenCalledWith('/messages/conversations', {
      params: { cursor: 'cursor-1' },
    })
    expect(store.conversations.map((c) => c.conversationId)).toEqual(['c1', 'c2', 'c3'])
    expect(store.conversationCursor).toBeNull()
    expect(store.hasMoreConversations).toBe(false)
    expect(store.isLoadingMoreConversations).toBe(false)
  })

  it('fetchMoreConversations does nothing when there is no further page', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice')]

    await store.fetchMoreConversations()

    expect(mockApi.get).not.toHaveBeenCalled()
  })

  it('fetchMoreConversations does not start a second request while one is in flight', async () => {
    const store = useMessageStore()
    store.conversationCursor = 'cursor-1'
    store.hasMoreConversations = true
    let resolve!: (value: unknown) => void
    mockApi.get.mockReturnValue(new Promise((r) => (resolve = r)))

    const first = store.fetchMoreConversations()
    await store.fetchMoreConversations()
    resolve({ data: { success: true, conversations: [], nextCursor: null, hasMore: false } })
    await first

    expect(mockApi.get).toHaveBeenCalledTimes(1)
  })

  it('fetchMoreConversations keeps the loaded pages when the request fails', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice')]
    store.conversationCursor = 'cursor-1'
    store.hasMoreConversations = true
    mockApi.get.mockRejectedValue(new Error('network'))

    await store.fetchMoreConversations()

    expect(store.conversations).toHaveLength(1)
    expect(store.conversationCursor).toBe('cursor-1')
    expect(store.error).not.toBeNull()
    expect(store.isLoadingMoreConversations).toBe(false)
  })

  it('fetchMoreConversations discards a page that was in flight when the list was refreshed', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice'), makeConvo('c2', 'Bob')]
    store.conversationCursor = 'cursor-2'
    store.hasMoreConversations = true
    let resolveStale!: (value: unknown) => void
    mockApi.get.mockReturnValueOnce(new Promise((r) => (resolveStale = r)))
    const stale = store.fetchMoreConversations()

    // Returning to the inbox reloads the first page while page 3 is in flight.
    mockApi.get.mockResolvedValueOnce({
      data: {
        success: true,
        conversations: [makeConvo('c1', 'Alice')],
        nextCursor: 'cursor-1',
        hasMore: true,
        hasUnread: false,
      },
    })
    await store.fetchConversations()

    resolveStale({
      data: {
        success: true,
        conversations: [makeConvo('c3', 'Carol')],
        nextCursor: 'cursor-3',
        hasMore: true,
        hasUnread: false,
      },
    })
    await stale

    expect(store.conversations.map((c) => c.conversationId)).toEqual(['c1'])
    expect(store.conversationCursor).toBe('cursor-1')
    expect(store.isLoadingMoreConversations).toBe(false)
  })

  it('setActiveConversationById fetches a conversation that is beyond the loaded pages', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice')]
    store.initialized = true
    mockApi.get.mockImplementation(async (url: string) =>
      url === '/messages/conversations/c99'
        ? { data: { success: true, conversation: makeConvo('c99', 'Zed') } }
        : { data: { success: true, messages: [], nextCursor: null, hasMore: false } }
    )

    await store.setActiveConversationById('c99')

    expect(store.activeConversation?.conversationId).toBe('c99')
    expect(store.conversations.map((c) => c.conversationId)).toEqual(['c1'])
  })

  it('handleIncomingMessage fetches an unloaded conversation and puts it on top without reloading the list', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice'), makeConvo('c2', 'Bob')]
    store.suppressMessageNotifications = true
    mockApi.get.mockResolvedValue({
      data: { success: true, conversation: makeConvo('c99', 'Zed') },
    })

    await store.handleIncomingMessage({ id: 'm1', conversationId: 'c99' } as IncomingMessageDTO)

    expect(mockApi.get).toHaveBeenCalledTimes(1)
    expect(mockApi.get).toHaveBeenCalledWith('/messages/conversations/c99')
    expect(store.conversations.map((c) => c.conversationId)).toEqual(['c99', 'c1', 'c2'])
  })

  it('markAsRead does not insert a conversation that is not in the loaded pages', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice')]
    mockApi.post.mockResolvedValue({
      data: { success: true, conversation: makeConvo('c99', 'Zed') },
    })

    await store.markAsRead('c99')

    expect(store.conversations.map((c) => c.conversationId)).toEqual(['c1'])
  })
})

describe('unread flag', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  const page = (hasUnread: boolean) => ({
    data: { success: true, conversations: [], nextCursor: null, hasMore: false, hasUnread },
  })

  it('takes the inbox-wide flag from the server, whatever the loaded page contains', async () => {
    const store = useMessageStore()
    mockApi.get.mockResolvedValue(page(true))
    await store.fetchConversations()
    expect(store.hasUnreadMessages).toBe(true)

    mockApi.get.mockResolvedValue(page(false))
    await store.fetchConversations()
    expect(store.hasUnreadMessages).toBe(false)
  })

  it('refreshes the flag when a further page is loaded', async () => {
    const store = useMessageStore()
    store.conversationCursor = 'cursor-1'
    store.hasMoreConversations = true
    mockApi.get.mockResolvedValue(page(true))

    await store.fetchMoreConversations()

    expect(store.hasUnreadMessages).toBe(true)
  })

  it('markAsRead keeps the flag while other conversations are unread, clears it otherwise', async () => {
    const store = useMessageStore()
    store.hasUnreadMessages = true
    const response = (hasUnread: boolean) => ({
      data: { success: true, conversation: makeConvo('c1', 'Alice'), hasUnread },
    })

    mockApi.post.mockResolvedValue(response(true))
    await store.markAsRead('c1')
    expect(store.hasUnreadMessages).toBe(true)

    mockApi.post.mockResolvedValue(response(false))
    await store.markAsRead('c1')
    expect(store.hasUnreadMessages).toBe(false)
  })

  it('a server snapshot taken before an incoming message does not clear the flag', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice'), makeConvo('c2', 'Bob')]
    store.suppressMessageNotifications = true
    let resolveMarkRead!: (value: unknown) => void
    mockApi.post.mockReturnValue(new Promise((r) => (resolveMarkRead = r)))
    const markRead = store.markAsRead('c1')

    await store.handleIncomingMessage({
      id: 'm1',
      conversationId: 'c2',
      senderId: 'partner-c2',
    } as IncomingMessageDTO)
    resolveMarkRead({
      data: { success: true, conversation: makeConvo('c1', 'Alice'), hasUnread: false },
    })
    await markRead

    expect(store.hasUnreadMessages).toBe(true)
  })

  it('an incoming message from the partner sets the flag', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice')]
    store.suppressMessageNotifications = true

    await store.handleIncomingMessage({
      id: 'm1',
      conversationId: 'c1',
      senderId: 'partner-c1',
    } as IncomingMessageDTO)

    expect(store.hasUnreadMessages).toBe(true)
  })

  it('a broadcast of my own message (missed-call notice) does not set the flag', async () => {
    const store = useMessageStore()
    store.conversations = [makeConvo('c1', 'Alice')]
    store.suppressMessageNotifications = true

    await store.handleIncomingMessage({
      id: 'm1',
      conversationId: 'c1',
      senderId: 'profile-1',
    } as IncomingMessageDTO)

    expect(store.hasUnreadMessages).toBe(false)
  })
})

describe('message editing', () => {
  const createdAt = new Date('2024-01-02T10:00:00Z')

  function makeMessage(overrides: Partial<MessageDTO> = {}): MessageDTO {
    return {
      id: 'msg-1',
      conversationId: 'convo-1',
      senderId: 'profile-1',
      content: 'helo',
      messageType: 'text/plain',
      createdAt,
      editedAt: null,
      sender: { id: 'profile-1', publicName: 'Me', profileImages: [] },
      isMine: true,
      attachment: null,
      images: [],
      ...overrides,
    }
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  describe('editableMessage', () => {
    it('is the last message when it is my own text message', () => {
      const store = useMessageStore()
      store.messages = [makeMessage({ id: 'older' }), makeMessage()]
      expect(store.editableMessage?.id).toBe('msg-1')
    })

    it.each([
      ['the partner sent it', { isMine: false }],
      ['it is a voice message', { messageType: 'audio/voice' }],
      ['it carries images', { images: [{} as any] }],
    ])('is null when %s', (_label, overrides) => {
      const store = useMessageStore()
      store.messages = [makeMessage(overrides)]
      expect(store.editableMessage).toBeNull()
    })

    it('is null once someone replied after my message', () => {
      const store = useMessageStore()
      store.messages = [makeMessage(), makeMessage({ id: 'reply', isMine: false })]
      expect(store.editableMessage).toBeNull()
    })
  })

  describe('editingMessage', () => {
    it('is set by startEditing and cleared by cancelEditing', () => {
      const store = useMessageStore()
      store.messages = [makeMessage()]

      store.startEditing()
      expect(store.editingMessage?.id).toBe('msg-1')

      store.cancelEditing()
      expect(store.editingMessage).toBeNull()
    })

    it('ends when a reply arrives in the active conversation', async () => {
      const store = useMessageStore()
      store.activeConversation = makeConvo('convo-1', 'Partner')
      store.conversations = [store.activeConversation]
      store.messages = [makeMessage()]
      store.startEditing()

      await store.handleIncomingMessage({
        ...makeMessage({ id: 'reply', isMine: false }),
        isArchived: false,
      })

      expect(store.editingMessage).toBeNull()
    })

    it('is cleared when switching conversations', () => {
      const store = useMessageStore()
      store.messages = [makeMessage()]
      store.startEditing()

      store.resetActiveConversation()

      expect(store.editingMessageId).toBeNull()
    })
  })

  describe('editMessage', () => {
    it('patches the message and replaces it in place', async () => {
      const store = useMessageStore()
      store.messages = [makeMessage()]
      store.startEditing()
      const edited = makeMessage({ content: 'hello', editedAt: new Date() })
      mockApi.patch.mockResolvedValue({ data: { success: true, message: edited } })

      const res = await store.editMessage('msg-1', 'hello')

      expect(mockApi.patch).toHaveBeenCalledWith('/messages/message/msg-1', { content: 'hello' })
      expect(res.success).toBe(true)
      expect(store.messages).toEqual([edited])
      // Leaving edit mode is the composer's job: it also restores the draft.
      expect(store.editingMessageId).toBe('msg-1')
    })

    it('returns the error status and stays in edit mode when the request fails', async () => {
      const store = useMessageStore()
      store.messages = [makeMessage()]
      store.startEditing()
      mockApi.patch.mockRejectedValue({
        isAxiosError: true,
        response: { status: 409, data: { message: 'Only the latest message can be edited' } },
      })

      const res = await store.editMessage('msg-1', 'hello')

      expect(res.success).toBe(false)
      expect(!res.success && res.status).toBe(409)
      expect(store.messages[0]!.content).toBe('helo')
      expect(store.editingMessageId).toBe('msg-1')
    })
  })

  describe('handleMessageUpdated (ws:message_updated)', () => {
    it('is registered on initialize', async () => {
      const store = useMessageStore()
      store.initialized = true
      await store.initialize()
      expect(mockBus.on).toHaveBeenCalledWith('ws:message_updated', store.handleMessageUpdated)
    })

    it('replaces the message, keeping its isMine, and updates the preview without bumping', () => {
      const store = useMessageStore()
      const other = makeConvo('convo-0', 'Other')
      const convo = {
        ...makeConvo('convo-1', 'Partner'),
        lastMessage: { content: 'helo', createdAt, messageType: 'text/plain', isMine: false },
      }
      store.conversations = [other, convo]
      store.messages = [makeMessage({ isMine: false })]

      // Broadcast payloads carry no isMine.
      const { isMine: _omit, ...broadcast } = makeMessage({
        content: 'hello',
        createdAt: createdAt.toISOString() as any,
      })
      store.handleMessageUpdated(broadcast as MessageDTO)

      expect(store.messages[0]).toMatchObject({ content: 'hello', isMine: false })
      expect(store.conversations.map((c) => c.conversationId)).toEqual(['convo-0', 'convo-1'])
      expect(store.conversations[1]!.lastMessage?.content).toBe('hello')
    })

    it('ignores updates for messages that are not loaded', () => {
      const store = useMessageStore()
      store.messages = [makeMessage()]

      store.handleMessageUpdated(makeMessage({ id: 'elsewhere', content: 'x' }))

      expect(store.messages).toEqual([makeMessage()])
    })
  })
})

describe('archived conversations', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  const convo = (id: string, isArchived: boolean, day: string): ConversationSummary => {
    const c = makeConvo(id, id)
    return {
      ...c,
      isArchived,
      conversation: { ...c.conversation, updatedAt: new Date(day) },
    }
  }
  const order = () => useMessageStore().sortedConversations.map((c) => c.conversationId)

  it('sorts archived conversations last, most recently active first within each group', () => {
    const store = useMessageStore()
    store.conversations = [
      convo('a', true, '2024-01-04'),
      convo('b', false, '2024-01-01'),
      convo('c', false, '2024-01-03'),
      convo('d', true, '2024-01-05'),
    ]
    expect(order()).toEqual(['c', 'b', 'd', 'a'])
  })

  it('setArchived sends the last seen message time and applies the response', async () => {
    const store = useMessageStore()
    const target = convo('a', false, '2024-01-04')
    store.conversations = [target, convo('b', false, '2024-01-01')]
    store.hasUnreadMessages = true
    mockApi.patch.mockResolvedValue({
      data: { success: true, conversation: { ...target, isArchived: true }, hasUnread: false },
    })

    await store.setArchived(target, true)

    expect(mockApi.patch).toHaveBeenCalledWith('/messages/conversations/a/archived', {
      isArchived: true,
      lastMessageAt: null,
    })
    expect(order()).toEqual(['b', 'a'])
    expect(store.hasUnreadMessages).toBe(false)
  })

  it('keeps the conversation when the request fails', async () => {
    const store = useMessageStore()
    const target = convo('a', false, '2024-01-04')
    store.conversations = [target]
    mockApi.patch.mockRejectedValue(new Error('offline'))

    await store.setArchived(target, true)

    expect(store.conversations[0]!.isArchived).toBe(false)
    expect(store.error).not.toBeNull()
  })

  const incoming = (overrides: Partial<IncomingMessageDTO> = {}) =>
    ({
      id: 'm1',
      conversationId: 'a',
      senderId: 'partner-a',
      createdAt: new Date('2024-01-05'),
      isArchived: true,
      ...overrides,
    }) as IncomingMessageDTO

  const deferredPatch = () => {
    let resolve!: (value: unknown) => void
    mockApi.patch.mockReturnValue(new Promise((r) => (resolve = r)))
    return (conversation: ConversationSummary) =>
      resolve({ data: { success: true, conversation, hasUnread: false } })
  }

  it('a message arriving before the hide response is applied stays muted and leaves no unread flag', async () => {
    const store = useMessageStore()
    const target = convo('a', false, '2024-01-04')
    store.conversations = [target]
    store.hasUnreadMessages = true
    const respond = deferredPatch()
    const archiving = store.setArchived(target, true)

    await store.handleIncomingMessage(incoming())
    respond({ ...target, isArchived: true })
    await archiving

    expect(store.conversations[0]!.isArchived).toBe(true)
    expect(store.conversations[0]!.lastMessage).toMatchObject({ id: 'm1' })
    expect(store.hasUnreadMessages).toBe(false)
    expect(mockBus.emit).not.toHaveBeenCalled()
  })

  it('a hide response arriving after a newer own reply does not hide the conversation again', async () => {
    const store = useMessageStore()
    const target = convo('a', false, '2024-01-04')
    store.conversations = [target]
    const respond = deferredPatch()
    const archiving = store.setArchived(target, true)

    mockApi.post.mockResolvedValue({
      data: {
        success: true,
        conversation: { ...target, lastMessage: { createdAt: new Date('2024-01-06') } },
        message: { id: 'm2', conversationId: 'a' },
      },
    })
    await store.sendMessage('partner-a', 'Hi')
    respond({ ...target, isArchived: true })
    await archiving

    expect(store.conversations[0]!.isArchived).toBe(false)
  })

  it('an unhide response is applied even if a message arrived in the meantime', async () => {
    const store = useMessageStore()
    const target = convo('a', true, '2024-01-04')
    store.conversations = [target]
    const respond = deferredPatch()
    const unarchiving = store.setArchived(target, false)

    await store.handleIncomingMessage(incoming())
    respond({ ...target, isArchived: false })
    await unarchiving

    expect(store.conversations[0]!.isArchived).toBe(false)
    expect(store.conversations[0]!.lastMessage).toMatchObject({ id: 'm1' })
  })

  it('a message archived elsewhere is muted and syncs the stale copy of this session', async () => {
    const store = useMessageStore()
    store.conversations = [convo('a', false, '2024-01-01'), convo('b', false, '2024-01-02')]

    await store.handleIncomingMessage(incoming())

    expect(order()).toEqual(['b', 'a'])
    expect(store.conversations[0]!.lastMessage).toMatchObject({ id: 'm1' })
    expect(store.hasUnreadMessages).toBe(false)
    expect(mockBus.emit).not.toHaveBeenCalled()
  })

  it('a message unarchived elsewhere notifies and syncs the stale copy of this session', async () => {
    const store = useMessageStore()
    store.conversations = [convo('a', true, '2024-01-01'), convo('b', false, '2024-01-02')]
    const message = incoming({ isArchived: false })

    await store.handleIncomingMessage(message)

    expect(order()).toEqual(['a', 'b'])
    expect(store.hasUnreadMessages).toBe(true)
    expect(mockBus.emit).toHaveBeenCalledWith('notification:new_message', message)
  })

  it('mutes an archived conversation outside the loaded pages, even if its summary fails to load', async () => {
    const store = useMessageStore()
    mockApi.get.mockResolvedValueOnce({
      data: { success: true, conversation: convo('a', true, '2024-01-03') },
    })
    await store.handleIncomingMessage(incoming())

    store.conversations = []
    mockApi.get.mockRejectedValueOnce(new Error('offline'))
    await store.handleIncomingMessage(incoming())

    expect(store.hasUnreadMessages).toBe(false)
    expect(mockBus.emit).not.toHaveBeenCalled()
  })

  it('an own missed-call notice unarchives', async () => {
    const store = useMessageStore()
    store.suppressMessageNotifications = true
    store.conversations = [convo('a', true, '2024-01-01'), convo('b', false, '2024-01-02')]

    await store.handleIncomingMessage(incoming({ senderId: 'profile-1', isArchived: false }))

    expect(order()).toEqual(['a', 'b'])
    expect(store.hasUnreadMessages).toBe(false)
  })

  it('an own reply unarchives', async () => {
    const store = useMessageStore()
    store.conversations = [convo('b', false, '2024-01-02'), convo('a', true, '2024-01-01')]
    mockApi.post.mockResolvedValue({
      data: {
        success: true,
        conversation: convo('a', false, '2024-01-03'),
        message: { id: 'm1', conversationId: 'a' },
      },
    })

    await store.sendMessage('partner-a', 'Hi')

    expect(order()).toEqual(['a', 'b'])
  })

  it('a late markAsRead response does not undo archiving', async () => {
    const store = useMessageStore()
    store.conversations = [convo('a', true, '2024-01-01')]
    mockApi.post.mockResolvedValue({
      data: {
        success: true,
        conversation: { ...convo('a', false, '2024-01-01'), lastReadAt: new Date('2024-02-01') },
        hasUnread: false,
      },
    })

    await store.markAsRead('a')

    expect(store.conversations[0]!.isArchived).toBe(true)
    expect(store.conversations[0]!.lastReadAt).toEqual(new Date('2024-02-01'))
  })
})
