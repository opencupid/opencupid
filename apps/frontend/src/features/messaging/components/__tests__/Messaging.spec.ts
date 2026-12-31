import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import type { InboxItem } from '@zod/interaction/interaction.dto'

const mockUseInfiniteScroll = vi.hoisted(() => vi.fn())
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vueuse/core')>()),
  useInfiniteScroll: mockUseInfiniteScroll,
}))

// Child components pull in heavy, browser-only dependencies; only the list matters here.
vi.mock('../ConversationSummaries.vue', () => ({
  default: {
    props: ['loadingMore'],
    template: '<div class="summaries" :data-loading-more="loadingMore" />',
  },
}))
vi.mock('../EmptyView.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/features/interaction/components/MatchesList.vue', () => ({
  default: { template: '<div class="matches-list" />' },
}))
vi.mock('@/features/interaction/components/ReceivedLikesTeaser.vue', () => ({
  default: { template: '<div class="likes-teaser" />' },
}))

vi.mock('@/features/publicprofile/components/PublicProfileView.vue', () => ({
  default: { template: '<div />' },
}))

vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn() }) }))

vi.mock('@/features/app/composables/useNotificationState', () => ({
  useNotificationState: () => ({
    hasUnreadMessages: ref(false),
    hasMatchNotifications: ref(false),
  }),
}))

vi.mock('@/features/app/composables/useDetailPanel', () => ({
  useDetailPanel: () => ({ show: vi.fn() }),
}))

const vm = {
  items: ref<InboxItem[]>([]),
  smiles: ref<InboxItem[]>([]),
  matches: ref<InboxItem[]>([]),
  fetchInbox: vi.fn(),
  markInboxSeen: vi.fn(),
  hideInboxItem: vi.fn(),
  canLoadMore: { value: false },
  fetchMoreConversations: vi.fn(),
  fetchConversations: vi.fn(),
  initialize: vi.fn(),
}

vi.mock('../../composables/useMessagingViewModel', () => ({
  useMessagingViewModel: () => ({
    conversations: ref([{ conversationId: 'c1' }]),
    activeConversation: ref(null),
    isLoading: ref(false),
    isLoadingMoreConversations: ref(true),
    canLoadMoreConversations: vm.canLoadMore,
    haveConversations: ref(true),
    isInitialized: ref(true),
    showEmptyState: ref(false),
    initialize: vm.initialize,
    fetchConversations: vm.fetchConversations,
    fetchMoreConversations: vm.fetchMoreConversations,
    handleMatchSelect: vi.fn(),
    handleProfileSelect: vi.fn(),
    items: vm.items,
    smiles: vm.smiles,
    matches: vm.matches,
    fetchInbox: vm.fetchInbox,
    markInboxSeen: vm.markInboxSeen,
    hideInboxItem: vm.hideInboxItem,
  }),
}))

import Messaging from '../Messaging.vue'

function mountMessaging() {
  return mount(Messaging, {
    global: { mocks: { $t: (k: string) => k } },
  })
}

enableAutoUnmount(afterEach)

describe('Messaging – conversation list infinite scroll', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vm.canLoadMore.value = false
  })

  it('pages conversations in from the element that scrolls the list', () => {
    const wrapper = mountMessaging()

    const [target, onLoadMore, options] = mockUseInfiniteScroll.mock.calls[0]!
    const scrollEl = wrapper.find('.overflow-auto').element
    expect(target.value).toBe(scrollEl)
    expect(scrollEl.contains(wrapper.find('.summaries').element)).toBe(true)

    onLoadMore()
    expect(vm.fetchMoreConversations).toHaveBeenCalledTimes(1)

    expect(options.canLoadMore()).toBe(false)
    vm.canLoadMore.value = true
    expect(options.canLoadMore()).toBe(true)
  })

  it('passes the loading-more state down to the list', () => {
    const wrapper = mountMessaging()
    expect(wrapper.find('.summaries').attributes('data-loading-more')).toBe('true')
  })
})

describe('Messaging – smiles and matches', () => {
  const smile = (id: string): InboxItem => ({ id, kind: 'smile', profile: null, isSeen: false })

  function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
    document.dispatchEvent(new Event('visibilitychange'))
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vm.items.value = []
    vm.smiles.value = []
    vm.matches.value = []
    setVisibility('visible')
  })

  it('loads the inbox when opened and on return to the tab', async () => {
    mountMessaging()
    await flushPromises()
    expect(vm.fetchInbox).toHaveBeenCalledTimes(1)

    setVisibility('hidden')
    await nextTick()
    expect(vm.fetchInbox).toHaveBeenCalledTimes(1)
    setVisibility('visible')
    await nextTick()
    expect(vm.fetchInbox).toHaveBeenCalledTimes(2)
  })

  it('reports nothing for an empty inbox', () => {
    mountMessaging()
    expect(vm.markInboxSeen).not.toHaveBeenCalled()
  })

  it('reports shown items as seen, again after each change of the list', async () => {
    vm.items.value = [smile('l1')]
    mountMessaging()
    expect(vm.markInboxSeen).toHaveBeenCalledTimes(1)

    vm.items.value = [smile('l2'), smile('l1')]
    await nextTick()
    expect(vm.markInboxSeen).toHaveBeenCalledTimes(2)
  })

  it('in a hidden tab, reports only on return to it', async () => {
    setVisibility('hidden')
    vm.items.value = [smile('l1')]
    mountMessaging()
    expect(vm.markInboxSeen).not.toHaveBeenCalled()

    setVisibility('visible')
    await nextTick()
    expect(vm.markInboxSeen).toHaveBeenCalledTimes(1)
  })

  it('shows the teaser whenever the server lists a smile', () => {
    expect(mountMessaging().find('.likes-teaser').exists()).toBe(false)
    vm.smiles.value = [smile('l1')]
    expect(mountMessaging().find('.likes-teaser').exists()).toBe(true)
  })

  it('shows the matches list whenever the server lists a match', () => {
    expect(mountMessaging().find('.matches-list').exists()).toBe(false)
    vm.matches.value = [{ ...smile('l1'), kind: 'match' }]
    expect(mountMessaging().find('.matches-list').exists()).toBe(true)
  })
})
