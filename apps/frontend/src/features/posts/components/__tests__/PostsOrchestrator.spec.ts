import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'

const reload = vi.fn()
const store = {
  hidePost: vi.fn(),
  showPost: vi.fn(),
  updateEvent: vi.fn(),
  updateCommunity: vi.fn(),
  deletePost: vi.fn(),
  deleteEvent: vi.fn(),
  deleteCommunity: vi.fn(),
}

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/features/myprofile/composables/useMyProfileRouteState', () => ({
  useMyProfileRouteState: () => ({
    subView: ref('myposts'),
    editingPostId: ref(undefined),
    editingEventId: ref(undefined),
    editingCommunityId: ref(undefined),
  }),
}))
vi.mock('@/features/myprofile/composables/useMyProfileViewModel', () => ({
  useMyProfileViewModel: () => ({ formData: {} }),
}))
vi.mock('@/features/userContent/stores/userContentStore', () => ({
  useUserContentStore: () => store,
}))
vi.mock('@/features/userContent/components/MyContentList.vue', () => ({
  default: {
    name: 'MyContentList',
    emits: ['intent:edit', 'intent:delete', 'intent:hide'],
    setup: (_: unknown, { expose }: any) => expose({ reload }),
    template: '<div />',
  },
}))
vi.mock('@/features/shared/components/FloatingButton.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('@/features/userContent/components/UserContentCreateMenu.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('../EditPostDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/features/events/components/EditEventDialog.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('@/features/community/components/EditCommunityDialog.vue', () => ({
  default: { template: '<div />' },
}))

import PostsOrchestrator from '../PostsOrchestrator.vue'

const refused = { success: false, message: 'refused', status: 404 }

async function trigger(intent: string, kind: string) {
  const list = mount(PostsOrchestrator).getComponent({ name: 'MyContentList' })
  list.vm.$emit(intent, { id: 'c1', kind, isVisible: true })
  await flushPromises()
}

beforeEach(() => {
  reload.mockReset()
  vi.stubGlobal('confirm', () => true)
})

describe('PostsOrchestrator', () => {
  const actions = [
    ['intent:hide', 'post', 'hidePost'],
    ['intent:hide', 'event', 'updateEvent'],
    ['intent:hide', 'community', 'updateCommunity'],
    ['intent:delete', 'post', 'deletePost'],
    ['intent:delete', 'event', 'deleteEvent'],
    ['intent:delete', 'community', 'deleteCommunity'],
  ] as const

  it.each(actions)('reloads the list when %s on a %s is refused', async (intent, kind, action) => {
    store[action].mockResolvedValue(refused)
    await trigger(intent, kind)
    expect(reload).toHaveBeenCalledOnce()
  })

  it.each(actions)('does not reload when %s on a %s succeeds', async (intent, kind, action) => {
    store[action].mockResolvedValue({ success: true })
    await trigger(intent, kind)
    expect(store[action]).toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})
