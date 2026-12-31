import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'

const mockFetchProfile = vi.fn()
const mockRouterPush = vi.fn()

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mockRouterPush }),
}))

vi.mock('@/lib/bootstrap', () => ({
  useBootstrap: () => ({ bootstrap: vi.fn() }),
}))

const mockMessageStore = vi.hoisted(() => ({
  initialized: true,
  suppressMessageNotifications: false,
  conversations: [] as unknown[],
  sortedConversations: [],
  setArchived: vi.fn(),
  activeConversation: null,
  isLoading: false,
  hasMoreConversations: false,
  isLoadingMoreConversations: false,
  fetchConversations: vi.fn(),
  fetchMoreConversations: vi.fn(),
  markAsRead: vi.fn(),
}))

vi.mock('@/features/messaging/stores/messageStore', () => ({
  useMessageStore: () => mockMessageStore,
}))

const inboxItems = vi.hoisted(() => ({ value: [] as unknown[] }))
vi.mock('@/features/interaction/composables/useInteractionsViewModel', () => ({
  useInteractionsViewModel: () => ({
    isInitialized: { value: true },
    items: inboxItems,
  }),
}))

vi.mock('@/features/publicprofile/composables/usePublicProfile', () => ({
  usePublicProfile: () => ({ fetchProfile: mockFetchProfile }),
}))

import { useMessagingViewModel } from '../useMessagingViewModel'

type Vm = ReturnType<typeof useMessagingViewModel>

let activeWrapper: VueWrapper | null = null

function mountVm(): Vm {
  let vm!: Vm
  const Host = defineComponent({
    setup() {
      vm = useMessagingViewModel()
      return () => h('div')
    },
  })
  activeWrapper = mount(Host)
  return vm
}

afterEach(() => {
  if (activeWrapper) {
    activeWrapper.unmount()
    activeWrapper = null
  }
})

describe('useMessagingViewModel – handleProfileSelect', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mockFetchProfile.mockReset()
    mockRouterPush.mockReset()
  })

  it('returns the fetched profile when fetchProfile succeeds', async () => {
    const profile = { id: 'prof-1', publicName: 'Alice' }
    mockFetchProfile.mockResolvedValue({ success: true, data: profile })

    const { handleProfileSelect } = mountVm()

    const result = await handleProfileSelect('prof-1')

    expect(mockFetchProfile).toHaveBeenCalledWith('prof-1')
    expect(result).toEqual(profile)
  })

  it('returns null when fetchProfile fails', async () => {
    mockFetchProfile.mockResolvedValue({ success: false })

    const { handleProfileSelect } = mountVm()
    const result = await handleProfileSelect('prof-x')

    expect(result).toBeNull()
  })
})

describe('useMessagingViewModel – handleMatchSelect', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mockFetchProfile.mockReset()
    mockRouterPush.mockReset()
  })

  it('navigates to ConversationNew route with the partner profileId', () => {
    const { handleMatchSelect } = mountVm()

    handleMatchSelect('prof-7')

    expect(mockRouterPush).toHaveBeenCalledWith({
      name: 'ConversationNew',
      params: { profileId: 'prof-7' },
    })
    // Match click no longer eagerly fetches the profile — that happens in
    // useConversationDetailViewModel after the route transition.
    expect(mockFetchProfile).not.toHaveBeenCalled()
  })
})

describe('useMessagingViewModel – conversation paging', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mockMessageStore.hasMoreConversations = false
    mockMessageStore.isLoading = false
    mockMessageStore.isLoadingMoreConversations = false
    mockMessageStore.fetchMoreConversations.mockReset()
  })

  it('can load more only when a further page exists and nothing is loading', () => {
    expect(mountVm().canLoadMoreConversations.value).toBe(false)

    mockMessageStore.hasMoreConversations = true
    expect(mountVm().canLoadMoreConversations.value).toBe(true)

    mockMessageStore.isLoadingMoreConversations = true
    expect(mountVm().canLoadMoreConversations.value).toBe(false)

    mockMessageStore.isLoadingMoreConversations = false
    mockMessageStore.isLoading = true
    expect(mountVm().canLoadMoreConversations.value).toBe(false)
  })

  it('fetchMoreConversations delegates to the store', async () => {
    await mountVm().fetchMoreConversations()
    expect(mockMessageStore.fetchMoreConversations).toHaveBeenCalledTimes(1)
  })
})

describe('useMessagingViewModel – empty state', () => {
  it.each([
    { conversations: [], items: [], empty: true },
    { conversations: [{}], items: [], empty: false },
    { conversations: [], items: [{ kind: 'smile' }], empty: false },
    { conversations: [], items: [{ kind: 'match' }], empty: false },
  ])('is $empty with $conversations and $items', ({ conversations, items, empty }) => {
    mockMessageStore.conversations = conversations
    inboxItems.value = items
    expect(mountVm().showEmptyState.value).toBe(empty)
    mockMessageStore.conversations = []
    inboxItems.value = []
  })
})

describe('useMessagingViewModel – archiving', () => {
  it('setArchived delegates to the store', async () => {
    const convo = { conversationId: 'c1' } as never
    await mountVm().setArchived(convo, true)
    expect(mockMessageStore.setArchived).toHaveBeenCalledWith(convo, true)
  })
})
