import { defineStore } from 'pinia'
import { useDebounceFn } from '@vueuse/core'
import { api, safeApiCall } from '@/lib/api'
import { bus } from '@/lib/bus'
import {
  InboxItemSchema,
  LikeResultSchema,
  type InboxItem,
  type LikeResult,
} from '@zod/interaction/interaction.dto'
import {
  InteractionContextSchema,
  type InteractionContext,
} from '@zod/interaction/interactionContext.dto'
import type { ProfileSummary } from '@zod/profile/profile.dto'
import type { InboxResponse, InteractionContextResponse, LikeResponse } from '@zod/apiResponse.dto'
import { storeError, storeSuccess, type StoreResponse } from '@/store/helpers'

interface InteractionState {
  // What the viewer's inbox lists, as the server sent it. Actions refetch when
  // they change what the server would list; only what the server has confirmed
  // (hidden, seen) is applied here first, so it shows even if the refetch fails.
  items: InboxItem[]
  contextByProfileId: Partial<Record<string, InteractionContext>>
  initialized: boolean
}

// Sequence of fetchInbox calls: only the latest one may write state.
let fetchSeq = 0

// How long to wait after a refused fetch: the server's rate limit is per minute.
const RETRY_DELAY = 60_000

const isMatchWith = (item: InboxItem, profileId: string) =>
  item.kind === 'match' && item.profile?.id === profileId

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
    onNewMatch({ profile }: { profile: ProfileSummary }) {
      this.fetchInbox()
      if (this.contextByProfileId[profile.id]) this.fetchContext(profile.id)
    },
    onConnected() {
      this.fetchInbox()
    },
    onProfileBlocked() {
      this.fetchInbox()
    },

    onMessageSent({ recipientId }: { recipientId: string }) {
      this.onMessageWith(recipientId)
    },
    onMessageReceived({ senderId }: { senderId: string }) {
      this.onMessageWith(senderId)
    },
    // A match is listed only until someone writes.
    onMessageWith(profileId: string) {
      if (this.items.some((i) => isMatchWith(i, profileId))) this.fetchInbox()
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
        // Refused, e.g. by the rate limit (safeApiCall itself waits out an outage).
        // The list may be out of date, so try again unless a later fetch does.
        setTimeout(() => {
          if (seq === fetchSeq) this.fetchInbox()
        }, RETRY_DELAY)
        return storeError(error)
      }
    },

    async sendLike(targetId: string, isAnonymous = true): Promise<StoreResponse<LikeResult>> {
      try {
        const res = await safeApiCall(() =>
          api.post<LikeResponse>(`/interactions/like/${targetId}`, { isAnonymous })
        )
        const result = LikeResultSchema.parse(res.data)

        // The match pop-up shows whether or not this refetch succeeds
        if (result.isMatch) await this.fetchInbox()
        await this.fetchContext(targetId)
        return storeSuccess(result)
      } catch (error) {
        console.error('Failed to like profile:', error)
        return storeError(error)
      }
    },

    async updateLike(targetId: string, isAnonymous: boolean): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.patch(`/interactions/like/${targetId}`, { isAnonymous }))
        await this.fetchContext(targetId)
        return storeSuccess()
      } catch (error) {
        console.error('Failed to update like:', error)
        return storeError(error)
      }
    },

    // Reports listed items, by default all, as shown to the viewer.
    async markInboxSeen(shown?: InboxItem[]): Promise<StoreResponse<void>> {
      const ids = (shown ?? this.items).filter((item) => !item.isSeen).map((item) => item.id)
      // The refetch below makes the inbox call this again, which ends here.
      if (ids.length === 0) return storeSuccess()
      try {
        await safeApiCall(() => api.post('/interactions/inbox/seen', { ids }))
        this.items = this.items.map((i) => (ids.includes(i.id) ? { ...i, isSeen: true } : i))
        return await this.fetchInbox()
      } catch (error) {
        console.error('Failed to mark inbox items as seen:', error)
        return storeError(error)
      }
    },

    // Reports the match with this person as shown to the viewer, by the pop-up.
    async markMatchSeen(profileId: string): Promise<StoreResponse<void>> {
      return this.markInboxSeen(this.items.filter((i) => isMatchWith(i, profileId)))
    },

    async hideInboxItem(id: string): Promise<StoreResponse<void>> {
      try {
        await safeApiCall(() => api.patch(`/interactions/inbox/${id}/hide`))
        this.items = this.items.filter((i) => i.id !== id)
        await this.fetchInbox()
        return storeSuccess()
      } catch (error) {
        console.error('Failed to hide received like:', error)
        return storeError(error)
      }
    },

    async passProfile(targetId: string): Promise<StoreResponse<void>> {
      try {
        const stage = this.contextByProfileId[targetId]?.stage
        await safeApiCall(() => api.post(`/interactions/pass/${targetId}`))
        // Takes back the viewer's smile, and with it a match. `smiled` may be out
        // of date: the other person can have smiled back since.
        if (stage === 'smiled' || stage === 'match') await this.fetchInbox()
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
      bus.on('ws:connected', this.onConnected)
      bus.on('profile:blocked', this.onProfileBlocked)
      bus.on('message:sent', this.onMessageSent)
      bus.on('ws:new_message', this.onMessageReceived)
      if (!this.initialized) {
        await this.fetchInbox()
      }
    },

    teardown() {
      bus.off('ws:new_like', this.onNewLike)
      bus.off('ws:update_like', this.onNewLike)
      bus.off('ws:new_match', this.onNewMatch)
      bus.off('ws:connected', this.onConnected)
      bus.off('profile:blocked', this.onProfileBlocked)
      bus.off('message:sent', this.onMessageSent)
      bus.off('ws:new_message', this.onMessageReceived)
      fetchSeq++ // drops an answer still on its way, and a retry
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
