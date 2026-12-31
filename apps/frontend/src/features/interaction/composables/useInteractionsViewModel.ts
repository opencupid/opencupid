import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useInteractionStore } from '../stores/useInteractionStore'

export function useInteractionsViewModel() {
  const store = useInteractionStore()

  return {
    items: computed(() => store.items),
    smiles: computed(() => store.items.filter((item) => item.kind === 'smile')),
    matches: computed(() => store.items.filter((item) => item.kind === 'match')),
    like: (targetId: string, isAnonymous?: boolean) => store.sendLike(targetId, isAnonymous),
    updateLike: store.updateLike,
    pass: store.passProfile,
    fetchInbox: store.fetchInbox,
    markInboxSeen: store.markInboxSeen,
    markMatchSeen: store.markMatchSeen,
    hideInboxItem: store.hideInboxItem,
    fetchContext: store.fetchContext,
    contextFor: (profileId: MaybeRefOrGetter<string>) =>
      computed(() => store.contextByProfileId[toValue(profileId)]),
    isInitialized: computed(() => store.initialized),
  }
}
