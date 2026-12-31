import { describe, it, expect, vi } from 'vitest'
import { reactive } from 'vue'

const mockMessageStore = reactive({ hasUnreadMessages: false })
const mockInteractionStore = reactive({ newMatchesCount: 0, receivedLikes: [] as unknown[] })

vi.mock('@/features/messaging/stores/messageStore', () => ({
  useMessageStore: () => mockMessageStore,
}))

vi.mock('@/features/interaction/stores/useInteractionStore', () => ({
  useInteractionStore: () => mockInteractionStore,
}))

import { useNotificationState } from '../useNotificationState'

describe('useNotificationState', () => {
  it('hasNotifications is false when no messages or matches', () => {
    mockMessageStore.hasUnreadMessages = false
    mockInteractionStore.newMatchesCount = 0
    mockInteractionStore.receivedLikes = []

    const { hasNotifications } = useNotificationState()
    expect(hasNotifications.value).toBe(false)
  })

  it('hasNotifications is true when there are unread messages', () => {
    mockMessageStore.hasUnreadMessages = true
    mockInteractionStore.newMatchesCount = 0
    mockInteractionStore.receivedLikes = []

    const { hasNotifications } = useNotificationState()
    expect(hasNotifications.value).toBe(true)
  })

  it('hasNotifications is true when there are new matches', () => {
    mockMessageStore.hasUnreadMessages = false
    mockInteractionStore.newMatchesCount = 2
    mockInteractionStore.receivedLikes = []

    const { hasNotifications } = useNotificationState()
    expect(hasNotifications.value).toBe(true)
  })

  it.each([
    { name: 'an unseen anonymous like', likes: [{ profile: null, isSeen: false }], expected: true },
    { name: 'a seen anonymous like', likes: [{ profile: null, isSeen: true }], expected: false },
    {
      name: 'an unseen named like',
      likes: [{ profile: { id: 'p1' }, isSeen: false }],
      expected: true,
    },
    {
      name: 'a seen named like',
      likes: [{ profile: { id: 'p1' }, isSeen: true }],
      expected: false,
    },
    {
      name: 'a new anonymous like next to a seen one',
      likes: [
        { profile: null, isSeen: true },
        { profile: null, isSeen: false },
      ],
      expected: true,
    },
  ])('with $name, hasNotifications is $expected', ({ likes, expected }) => {
    mockMessageStore.hasUnreadMessages = false
    mockInteractionStore.newMatchesCount = 0
    mockInteractionStore.receivedLikes = likes

    const { hasMatchNotifications, hasNotifications } = useNotificationState()
    expect(hasMatchNotifications.value).toBe(expected)
    expect(hasNotifications.value).toBe(expected)
  })
})
