import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, nextTick, ref } from 'vue'
import type { ReceivedLike } from '@zod/interaction/interaction.dto'

const receivedLikes = ref<ReceivedLike[]>([])
const hideReceivedLike = vi.fn()
const markReceivedLikesSeen = vi.fn()
const refreshInteractions = vi.fn()

vi.mock('../../composables/useInteractionsViewModel', () => ({
  useInteractionsViewModel: () => ({
    receivedLikes,
    receivedLikesCount: computed(() => receivedLikes.value.length),
    haveReceivedLikes: computed(() => receivedLikes.value.length > 0),
    refreshInteractions,
    hideReceivedLike,
    markReceivedLikesSeen,
  }),
}))

import ReceivedLikesTeaser from '../ReceivedLikesTeaser.vue'

function like(id: string, profile: ReceivedLike['profile']): ReceivedLike {
  return {
    id,
    profile,
    isMatch: false,
    isNew: true,
    isSeen: false,
    isAnonymous: profile === null,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function mountTeaser() {
  return mount(ReceivedLikesTeaser, {
    global: {
      mocks: { $t: (k: string) => k },
      stubs: {
        BRow: { template: '<div><slot /></div>' },
        BCol: { template: '<div><slot /></div>' },
        RevealedLikeCard: {
          emits: ['click'],
          template: '<i class="revealed" @click="$emit(\'click\')" />',
        },
        AnonymousLikeCard: { template: '<i class="anonymous" />' },
      },
    },
  })
}

enableAutoUnmount(afterEach)

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('ReceivedLikesTeaser', () => {
  beforeEach(() => {
    hideReceivedLike.mockReset()
    markReceivedLikesSeen.mockReset()
    refreshInteractions.mockReset()
    setVisibility('visible')
    receivedLikes.value = []
  })

  const named = (id: string, publicName: string) => like(id, { id: `p-${id}`, publicName } as any)

  it('shows every named like, and one card for all anonymous ones', () => {
    receivedLikes.value = [
      ...['l1', 'l2', 'l3', 'l4', 'l5'].map((id) => named(id, id)),
      like('l6', null),
      like('l7', null),
    ]
    const wrapper = mountTeaser()

    expect(wrapper.findAll('.revealed')).toHaveLength(5)
    expect(wrapper.findAll('.anonymous')).toHaveLength(1)
  })

  it('shows no anonymous card when every like is named', () => {
    receivedLikes.value = [named('l1', 'Anna')]
    expect(mountTeaser().find('.anonymous').exists()).toBe(false)
  })

  it('shows a hide button on named cards only', () => {
    receivedLikes.value = [named('l1', 'Anna'), like('l2', null)]
    const buttons = mountTeaser().findAll('[data-testid="hide-received-like"]')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.attributes('aria-label')).toBe('matches.hide_like')
  })

  it('hides the clicked like by its id without selecting the card', async () => {
    receivedLikes.value = [named('l1', 'Anna'), named('l2', 'Bea')]
    const wrapper = mountTeaser()

    await wrapper.findAll('[data-testid="hide-received-like"]')[1]!.trigger('click')

    expect(hideReceivedLike).toHaveBeenCalledWith('l2')
    expect(wrapper.emitted('interaction:selected')).toBeUndefined()
  })

  it('reports nothing without smiles, then reports when one appears', async () => {
    mountTeaser()
    expect(markReceivedLikesSeen).not.toHaveBeenCalled()

    receivedLikes.value = [like('l1', null)]
    await nextTick()
    expect(markReceivedLikesSeen).toHaveBeenCalledOnce()
  })

  // Anonymous smiles share one card, so a new one can leave the list looking the same.
  it('reports after every refresh of the list, not for the list from before', async () => {
    const four = ['l1', 'l2', 'l3', 'l4'].map((id) => like(id, null))
    receivedLikes.value = four
    mountTeaser()
    expect(refreshInteractions).toHaveBeenCalledOnce()
    expect(markReceivedLikesSeen).not.toHaveBeenCalled()

    receivedLikes.value = [...four]
    await nextTick()
    expect(markReceivedLikesSeen).toHaveBeenCalledOnce()

    receivedLikes.value = [...four]
    await nextTick()
    expect(markReceivedLikesSeen).toHaveBeenCalledTimes(2)
  })

  it('reports nothing in a hidden tab', async () => {
    setVisibility('hidden')
    mountTeaser()

    receivedLikes.value = [like('l1', null)]
    await nextTick()
    expect(markReceivedLikesSeen).not.toHaveBeenCalled()
  })

  // A smile that arrived meanwhile is not in the list yet.
  it('on return to the tab, refreshes the list before reporting', async () => {
    mountTeaser()
    receivedLikes.value = [like('l1', null)]
    await nextTick()
    setVisibility('hidden')
    await nextTick()
    markReceivedLikesSeen.mockClear()
    refreshInteractions.mockClear()

    setVisibility('visible')
    await nextTick()
    expect(refreshInteractions).toHaveBeenCalledOnce()
    expect(markReceivedLikesSeen).not.toHaveBeenCalled()

    receivedLikes.value = [like('l2', null), like('l1', null)]
    await nextTick()
    expect(markReceivedLikesSeen).toHaveBeenCalledOnce()
  })
})
