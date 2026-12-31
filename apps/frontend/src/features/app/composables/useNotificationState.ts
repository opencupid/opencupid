import { computed } from 'vue'
import { useMessageStore } from '@/features/messaging/stores/messageStore'
import { useInteractionStore } from '@/features/interaction/stores/useInteractionStore'

export function useNotificationState() {
  const messageStore = useMessageStore()
  const interactionStore = useInteractionStore()

  const hasUnreadMessages = computed(() => messageStore.hasUnreadMessages)
  // Matches and received likes notify until the inbox has shown them.
  const hasMatchNotifications = computed(() => interactionStore.items.some((item) => !item.isSeen))
  const hasNotifications = computed(() => hasUnreadMessages.value || hasMatchNotifications.value)

  return { hasUnreadMessages, hasMatchNotifications, hasNotifications }
}
