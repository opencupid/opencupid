import { computed, ref, shallowReactive } from 'vue'
import { defineStore } from 'pinia'
import { useTimeoutFn } from '@vueuse/core'
import { api, safeApiCall } from '@/lib/api'
import { bus } from '@/lib/bus'
import { storeError, storeSuccess, type StoreResponse } from '@/store/helpers'
import { useInteractionStore } from '@/features/interaction/stores/useInteractionStore'
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import type { InteractionEdgePair } from '@zod/interaction/interaction.dto'
import type { MatchQueueResponse, MatchQueueStatusResponse } from '@zod/apiResponse.dto'
import { MatchQueueItemSchema, type MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'

const STATUS_DEBOUNCE_MS = 2000

/**
 * The people the viewer can smile at or pass on, best first. A smile or pass
 * takes its item out at once and is saved in the background; the queue reloads
 * itself when it runs out.
 */
export const useMatchQueueStore = defineStore('matchQueue', () => {
  const items = ref<MatchQueueItem[]>([])
  /** The last load found nobody. False after a failed load. */
  const isCaughtUp = ref(false)
  /** Someone in the queue has not been shown yet. */
  const hasNew = ref(false)

  const isFetching = ref(false)
  /** Profiles whose smile or pass is being saved. */
  const pending = shallowReactive(new Set<string>())
  /** Also true while an empty queue waits for the last saves before it reloads. */
  const isLoading = computed(() => isFetching.value || (!items.value.length && pending.size > 0))

  // Profiles saved since the latest load began: its answer may predate the save.
  const savedSinceLoad = new Set<string>()
  // Only the latest load and status request may write state.
  let loadSeq = 0
  let statusSeq = 0

  async function load(): Promise<StoreResponse<void>> {
    const seq = ++loadSeq
    savedSinceLoad.clear()
    items.value = []
    isCaughtUp.value = false
    isFetching.value = true
    try {
      const res = await safeApiCall(() => api.get<MatchQueueResponse>('/match-queue'))
      if (seq !== loadSeq) return storeSuccess()

      const received = MatchQueueItemSchema.array().parse(res.data.items)
      const open = received.filter(
        ({ profile: { id } }) => !pending.has(id) && !savedSinceLoad.has(id)
      )
      // The items here now came back during the load, because saving them failed.
      // They stay as they are on screen, so the front card doesn't change.
      const openIds = new Set(open.map((i) => i.profile.id))
      const returned = items.value.filter((i) => openIds.has(i.profile.id))
      const returnedIds = new Set(returned.map((i) => i.profile.id))
      items.value = [...returned, ...open.filter((i) => !returnedIds.has(i.profile.id))]

      // With a save pending, the reload that follows it decides.
      if (!items.value.length && !pending.size) {
        if (received.length) return load()
        isCaughtUp.value = true
      }
      return storeSuccess()
    } catch (error) {
      // A later load replaced this one: its outcome is the one that counts.
      if (seq !== loadSeq) return storeSuccess()
      return storeError(error, 'Failed to load the match queue')
    } finally {
      if (seq === loadSeq) isFetching.value = false
    }
  }

  /** Succeeds without data, sending nothing, while an earlier action is being saved. */
  async function save<T>(
    item: MatchQueueItem,
    send: () => Promise<StoreResponse<T>>
  ): Promise<StoreResponse<T>> {
    const { id } = item.profile
    if (pending.has(id)) return storeSuccess()
    const withoutItem = () => items.value.filter((i) => i.profile.id !== id)

    items.value = withoutItem()
    pending.add(id)
    const response = await send()
    // Not pending any more: the user logged out meanwhile.
    if (!pending.delete(id)) return response

    if (response.success) savedSinceLoad.add(id)
    else items.value = [item, ...withoutItem()]

    // A load under way sees to an empty queue itself.
    if (!items.value.length && !pending.size && !isFetching.value) void load()
    return response
  }

  const smile = (item: MatchQueueItem): Promise<StoreResponse<InteractionEdgePair>> =>
    save(item, () => useInteractionStore().sendLike(item.profile.id, true))

  const pass = (item: MatchQueueItem): Promise<StoreResponse<void>> =>
    save(item, () => useInteractionStore().passProfile(item.profile.id))

  /** With dating off nobody is new, and the server isn't asked: it would refuse. */
  async function refreshStatus(): Promise<void> {
    const seq = ++statusSeq
    if (!useOwnerProfileStore().profile?.isDatingActive) {
      hasNew.value = false
      return
    }
    try {
      const res = await safeApiCall(() => api.get<MatchQueueStatusResponse>('/match-queue/status'))
      if (seq === statusSeq) hasNew.value = res.data.hasNew
    } catch (error) {
      console.error('Failed to fetch match queue status:', error)
    }
  }

  async function markShown(profileId: string): Promise<void> {
    try {
      await safeApiCall(() => api.post(`/match-queue/${profileId}/shown`))
    } catch (error) {
      console.error('Failed to mark profile as shown:', error)
    }
  }

  function reset() {
    loadSeq++
    statusSeq++
    pending.clear()
    savedSinceLoad.clear()
    items.value = []
    isFetching.value = false
    isCaughtUp.value = false
    hasNew.value = false
  }

  return {
    items,
    isLoading,
    isCaughtUp,
    hasNew,
    load,
    refreshStatus,
    smile,
    pass,
    markShown,
    reset,
  }
})

// Starting it again restarts the wait, so a burst of smiles causes one request.
const statusTimer = useTimeoutFn(() => useMatchQueueStore().refreshStatus(), STATUS_DEBOUNCE_MS, {
  immediate: false,
})

bus.on('ws:new_like', () => statusTimer.start())

bus.on('auth:logout', () => {
  statusTimer.stop()
  useMatchQueueStore().reset()
})
