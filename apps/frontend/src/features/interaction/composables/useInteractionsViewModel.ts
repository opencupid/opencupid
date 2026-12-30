import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useInteractionStore } from '../stores/useInteractionStore'

export function useInteractionsViewModel() {
  const store = useInteractionStore()

  return {
    likesSent: computed(() => store.sent),
    matches: computed(() => store.matches),
    haveMatches: computed(() => store.matches.length > 0),
    haveNewMatches: computed(() => store.newMatchesCount > 0),
    haveReceivedLikes: computed(() => store.receivedLikes.length > 0),
    haveSentLikes: computed(() => store.sent.length > 0),
    receivedLikes: computed(() => store.receivedLikes),
    receivedLikesCount: computed(() => store.receivedLikes.length),
    newMatchesCount: computed(() => store.newMatchesCount),
    like: (targetId: string, isAnonymous?: boolean) => store.sendLike(targetId, isAnonymous),
    updateLike: store.updateLike,
    pass: store.passProfile,
    hideReceivedLike: store.hideReceivedLike,
    markReceivedLikesSeen: store.markReceivedLikesSeen,
    markMatchesSeen: store.markMatchesSeen,
    refreshInteractions: store.fetchInteractions,
    fetchContext: store.fetchContext,
    contextFor: (profileId: MaybeRefOrGetter<string>) =>
      computed(() => store.contextByProfileId[toValue(profileId)]),
    initialize: store.initialize,
    isInitialized: computed(() => store.initialized),
    isLoading: computed(() => store.loading || !store.initialized),
  }
}
