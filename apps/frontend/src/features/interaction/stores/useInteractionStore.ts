import { defineStore } from 'pinia'
import { useDebounceFn } from '@vueuse/core'
import { api, safeApiCall } from '@/lib/api'
import { bus } from '@/lib/bus'
import {
  InteractionEdgePairSchema,
  InteractionStatsSchema,
  type InteractionEdge,
  type InteractionEdgePair,
  type ReceivedLike,
} from '@zod/interaction/interaction.dto'
import {
  InteractionContextSchema,
  type InteractionContext,
} from '@zod/interaction/interactionContext.dto'
import type {
  InteractionContextResponse,
  InteractionEdgeResponse,
  InteractionStatsResponse,
} from '@zod/apiResponse.dto'
import { storeError, storeSuccess, type StoreError, type StoreResponse } from '@/store/helpers'

interface InteractionState {
  sent: InteractionEdge[]
  receivedLikes: ReceivedLike[]
  newMatchesCount: number
  matches: InteractionEdge[]
  passed: string[] // just IDs for now
  contextByProfileId: Partial<Record<string, InteractionContext>>
  loading: boolean
  initialized: boolean
  error: StoreError | null
}

// Sequence of fetchInteractions calls: only the latest one may write state.
let fetchSeq = 0

export const useInteractionStore = defineStore('interaction', {
  state: (): InteractionState => ({
    sent: [],
    receivedLikes: [],
    newMatchesCount: 0,
    matches: [],
    passed: [],
    contextByProfileId: {},
    loading: false,
    initialized: false,
    error: null,
  }),

  actions: {
    onNewLike() {
      debouncedFetchInteractions()
    },
    onNewMatch(edge: InteractionEdge) {
      if (edge.isMatch && !this.matches.some((e) => e.profile.id === edge.profile.id)) {
        this.matches.unshift(edge)
        this.newMatchesCount++
      }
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

    async fetchInteractions(): Promise<StoreResponse<void>> {
      const seq = ++fetchSeq
      this.loading = true
      try {
        const res = await safeApiCall(() => api.get<InteractionStatsResponse>('/interactions'))
        // A later fetch has started since: this snapshot may predate a change
        // that one already reflects, so it must not overwrite it.
        if (seq !== fetchSeq) return storeSuccess()
        const stats = InteractionStatsSchema.parse(res.data.stats)
        this.sent = stats.sent
        this.matches = stats.matches
        this.receivedLikes = stats.receivedLikes
        this.newMatchesCount = stats.newMatchesCount
        this.initialized = true
        return storeSuccess()
      } catch (error) {
        return storeError(error)
      } finally {
        if (seq === fetchSeq) this.loading = false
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

        if (pair.isMatch) {
          this.matches.push(pair.to)
          this.receivedLikes = this.receivedLikes.filter((e) => e.profile?.id !== targetId)
          // Only the server knows whether the match counts as new: not when the
          // viewer had already seen the smile they returned.
          await this.fetchInteractions()
        } else {
          this.sent.push(pair.to)
        }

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

        // Update the sent edge with new isAnonymous value
        const sentIdx = this.sent.findIndex((e) => e.profile.id === targetId)
        if (sentIdx !== -1) {
          this.sent[sentIdx] = pair.from
        }

        await this.fetchContext(targetId)
        return storeSuccess(pair)
      } catch (error) {
        console.error('Failed to update like:', error)
        return storeError(error)
      }
    },

    async removeLike(targetId: string): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.delete(`/interactions/like/${targetId}`))
        this.sent = this.sent.filter((e) => e.profile.id !== targetId)
        this.matches = this.matches.filter((e) => e.profile.id !== targetId)
        return storeSuccess()
      } catch (error) {
        console.error('Failed to unlike profile:', error)
        return storeError(error)
      }
    },

    async markReceivedLikesSeen(): Promise<StoreResponse<void>> {
      const likeIds = this.receivedLikes.filter((l) => !l.isSeen).map((l) => l.id)
      // The refetch below makes the teaser call this again, which ends here.
      if (likeIds.length === 0) return storeSuccess()
      try {
        await safeApiCall(() => api.post('/interactions/received/seen', { likeIds }))
        // Refetch so that an older refresh still in flight, which may predate
        // the marking, is discarded and cannot show the likes as unseen.
        await this.fetchInteractions()
        return storeSuccess()
      } catch (error) {
        console.error('Failed to mark received likes as seen:', error)
        return storeError(error)
      }
    },

    async markMatchesSeen(): Promise<StoreResponse<void>> {
      // The refetch below makes the list call this again, which ends here.
      if (this.newMatchesCount === 0) return storeSuccess()
      const reportedCount = this.newMatchesCount
      const profileIds = this.matches.map((m) => m.profile.id)
      try {
        await safeApiCall(() => api.post('/interactions/matches/seen', { profileIds }))
        // Holds even if the refetch fails. A match that arrived since still counts.
        this.newMatchesCount = Math.max(0, this.newMatchesCount - reportedCount)
        // Refetch for the same reason as in markReceivedLikesSeen.
        return await this.fetchInteractions()
      } catch (error) {
        console.error('Failed to mark matches as seen:', error)
        return storeError(error)
      }
    },

    async hideReceivedLike(likeId: string): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.patch(`/interactions/received/${likeId}/hide`))
        this.receivedLikes = this.receivedLikes.filter((l) => l.id !== likeId)
        // Refetch so that an older refresh still in flight, which may predate
        // the hide, is discarded and cannot restore the like.
        await this.fetchInteractions()
        return storeSuccess()
      } catch (error) {
        console.error('Failed to hide received like:', error)
        return storeError(error)
      }
    },

    async passProfile(targetId: string): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.post(`/interactions/pass/${targetId}`))
        if (!this.passed.includes(targetId)) {
          this.passed.push(targetId)
        }
        // Optionally: remove from sent/matches if previously liked
        this.sent = this.sent.filter((e) => e.profile.id !== targetId)
        this.matches = this.matches.filter((e) => e.profile.id !== targetId)
        await this.fetchContext(targetId)
        return storeSuccess()
      } catch (error) {
        console.error('Failed to pass profile:', error)
        return storeError(error)
      }
    },

    async unpassProfile(targetId: string): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.delete(`/interactions/pass/${targetId}`))
        this.passed = this.passed.filter((id) => id !== targetId)
        return storeSuccess()
      } catch (error) {
        console.error('Failed to unpass profile:', error)
        return storeError(error)
      }
    },

    async initialize() {
      bus.on('ws:new_like', this.onNewLike)
      bus.on('ws:update_like', this.onNewLike)
      bus.on('ws:new_match', this.onNewMatch)
      if (!this.initialized) {
        await this.fetchInteractions()
      }
    },

    teardown() {
      bus.off('ws:new_like', this.onNewLike)
      bus.off('ws:update_like', this.onNewLike)
      bus.off('ws:new_match', this.onNewMatch)
      // Remove any other event listeners you may have added
      this.sent = []
      this.receivedLikes = []
      this.matches = []
      this.passed = []
      this.contextByProfileId = {}
      this.loading = false
      this.initialized = false
      this.error = null
    },
  },
})

const debouncedFetchInteractions = useDebounceFn(() => {
  useInteractionStore().fetchInteractions()
}, 2000)

bus.on('auth:logout', () => {
  useInteractionStore().teardown()
})
