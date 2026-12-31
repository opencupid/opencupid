import { defineStore } from 'pinia'
import { useDebounceFn } from '@vueuse/core'
import { api, safeApiCall } from '@/lib/api'
import { bus } from '@/lib/bus'
import {
  InboxItemSchema,
  InteractionEdgePairSchema,
  type InboxItem,
  type InteractionEdgePair,
} from '@zod/interaction/interaction.dto'
import {
  InteractionContextSchema,
  type InteractionContext,
} from '@zod/interaction/interactionContext.dto'
import type {
  InboxResponse,
  InteractionContextResponse,
  InteractionEdgeResponse,
} from '@zod/apiResponse.dto'
import { storeError, storeSuccess, type StoreResponse } from '@/store/helpers'

interface InteractionState {
  // What the viewer's inbox lists, exactly as the server sent it. Actions never
  // edit it: they refetch when they change what the server would list.
  items: InboxItem[]
  contextByProfileId: Partial<Record<string, InteractionContext>>
  initialized: boolean
}

// Sequence of fetchInbox calls: only the latest one may write state.
let fetchSeq = 0

export const useInteractionStore = defineStore('interaction', {
  state: (): InteractionState => ({
    items: [],
    contextByProfileId: {},
    initialized: false,
  }),

  actions: {
    onNewLike() {
      debouncedFetchInbox()
    },
    onNewMatch() {
      this.fetchInbox()
    },

    // Fetch the viewer's interaction context with a target profile.
    // Cached on the store keyed by profileId so consumers can read it
    // reactively after the first round-trip without re-issuing the request.
    async fetchContext(profileId: string): Promise<StoreResponse<InteractionContext>> {
      try {
        const res = await safeApiCall(() =>
          api.get<InteractionContextResponse>(`/interactions/context/${profileId}`)
        )
        const context = InteractionContextSchema.parse(res.data.context)
        this.contextByProfileId[profileId] = context
        return storeSuccess(context)
      } catch (error) {
        return storeError(error)
      }
    },

    async fetchInbox(): Promise<StoreResponse<void>> {
      const seq = ++fetchSeq
      try {
        const res = await safeApiCall(() => api.get<InboxResponse>('/interactions/inbox'))
        // A later fetch or a logout came since: this answer may predate a change
        // that one already reflects, so it must not overwrite it.
        if (seq !== fetchSeq) return storeSuccess()
        this.items = InboxItemSchema.array().parse(res.data.items)
        this.initialized = true
        return storeSuccess()
      } catch (error) {
        return storeError(error)
      }
    },

    async sendLike(
      targetId: string,
      isAnonymous = true
    ): Promise<StoreResponse<InteractionEdgePair>> {
      try {
        const res = await safeApiCall(() =>
          api.post<InteractionEdgeResponse>(`/interactions/like/${targetId}`, {
            isAnonymous,
          })
        )

        // Parse and validate the response shape
        const pair = InteractionEdgePairSchema.parse(res.data.pair)

        // The match pop-up shows whether or not this refetch succeeds
        if (pair.isMatch) await this.fetchInbox()
        await this.fetchContext(targetId)
        return storeSuccess(pair)
      } catch (error) {
        console.error('Failed to like profile:', error)
        return storeError(error)
      }
    },

    async updateLike(
      targetId: string,
      isAnonymous: boolean
    ): Promise<StoreResponse<InteractionEdgePair>> {
      try {
        const res = await safeApiCall(() =>
          api.patch<InteractionEdgeResponse>(`/interactions/like/${targetId}`, {
            isAnonymous,
          })
        )

        const pair = InteractionEdgePairSchema.parse(res.data.pair)

        await this.fetchContext(targetId)
        return storeSuccess(pair)
      } catch (error) {
        console.error('Failed to update like:', error)
        return storeError(error)
      }
    },

    // Reports the listed items as shown to the viewer.
    async markInboxSeen(): Promise<StoreResponse<void>> {
      const ids = this.items.filter((item) => !item.isSeen).map((item) => item.id)
      // The refetch below makes the inbox call this again, which ends here.
      if (ids.length === 0) return storeSuccess()
      try {
        await safeApiCall(() => api.post('/interactions/inbox/seen', { ids }))
        return await this.fetchInbox()
      } catch (error) {
        console.error('Failed to mark inbox items as seen:', error)
        return storeError(error)
      }
    },

    async hideInboxItem(id: string): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.patch(`/interactions/inbox/${id}/hide`))
        await this.fetchInbox()
        return storeSuccess()
      } catch (error) {
        console.error('Failed to hide received like:', error)
        return storeError(error)
      }
    },

    async passProfile(targetId: string): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.post(`/interactions/pass/${targetId}`))
        await this.fetchContext(targetId)
        return storeSuccess()
      } catch (error) {
        console.error('Failed to pass profile:', error)
        return storeError(error)
      }
    },

    async initialize() {
      bus.on('ws:new_like', this.onNewLike)
      bus.on('ws:update_like', this.onNewLike)
      bus.on('ws:new_match', this.onNewMatch)
      if (!this.initialized) {
        await this.fetchInbox()
      }
    },

    teardown() {
      bus.off('ws:new_like', this.onNewLike)
      bus.off('ws:update_like', this.onNewLike)
      bus.off('ws:new_match', this.onNewMatch)
      fetchSeq++ // drops an answer still on its way
      this.items = []
      this.contextByProfileId = {}
      this.initialized = false
    },
  },
})

const debouncedFetchInbox = useDebounceFn(() => {
  useInteractionStore().fetchInbox()
}, 2000)

bus.on('auth:logout', () => {
  useInteractionStore().teardown()
})
