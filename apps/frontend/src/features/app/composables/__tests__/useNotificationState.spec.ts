import { describe, it, expect, vi } from 'vitest'
import { reactive } from 'vue'

const mockMessageStore = reactive({ hasUnreadMessages: false })
const mockInteractionStore = reactive({ items: [] as unknown[] })

vi.mock('@/features/messaging/stores/messageStore', () => ({
  useMessageStore: () => mockMessageStore,
}))

vi.mock('@/features/interaction/stores/useInteractionStore', () => ({
  useInteractionStore: () => mockInteractionStore,
}))

import { useNotificationState } from '../useNotificationState'

describe('useNotificationState', () => {
  const unseen = (kind: string) => ({ kind, isSeen: false })
  const seen = (kind: string) => ({ kind, isSeen: true })

  it.each([
    { name: 'an empty inbox', items: [], expected: false },
    { name: 'an unseen smile', items: [unseen('smile')], expected: true },
    { name: 'an unseen match', items: [unseen('match')], expected: true },
    { name: 'only seen items', items: [seen('match'), seen('smile')], expected: false },
    {
      name: 'a new smile next to a seen one',
      items: [seen('smile'), unseen('smile')],
      expected: true,
    },
  ])('with $name, notifies: $expected', ({ items, expected }) => {
    mockMessageStore.hasUnreadMessages = false
    mockInteractionStore.items = items

    const { hasMatchNotifications, hasNotifications } = useNotificationState()
    expect(hasMatchNotifications.value).toBe(expected)
    expect(hasNotifications.value).toBe(expected)
  })

  it('notifies of unread messages', () => {
    mockMessageStore.hasUnreadMessages = true
    mockInteractionStore.items = []

    const { hasMatchNotifications, hasNotifications } = useNotificationState()
    expect(hasMatchNotifications.value).toBe(false)
    expect(hasNotifications.value).toBe(true)
  })
})
