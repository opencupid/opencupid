import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, nextTick, ref } from 'vue'
import type { ReceivedLike } from '@zod/interaction/interaction.dto'

const receivedLikes = ref<ReceivedLike[]>([])
const hideReceivedLike = vi.fn()
const markReceivedLikesSeen = vi.fn()

vi.mock('../../composables/useInteractionsViewModel', () => ({
  useInteractionsViewModel: () => ({
    receivedLikes,
    receivedLikesCount: computed(() => receivedLikes.value.length),
    haveReceivedLikes: computed(() => receivedLikes.value.length > 0),
    refreshInteractions: vi.fn(),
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
    setVisibility('visible')
    receivedLikes.value = []
  })

  it('shows a hide button on every card, anonymous or revealed', () => {
    receivedLikes.value = [
      like('clike0000000000000000001', null),
      like('clike0000000000000000002', { id: 'p2', publicName: 'Anna' } as any),
    ]
    const wrapper = mountTeaser()
    const buttons = wrapper.findAll('[data-testid="hide-received-like"]')
    expect(buttons).toHaveLength(2)
    expect(buttons[0]!.attributes('aria-label')).toBe('matches.hide_like')
  })

  it('hides the clicked like by its id without selecting the card', async () => {
    receivedLikes.value = [
      like('clike0000000000000000001', null),
      like('clike0000000000000000002', { id: 'p2', publicName: 'Anna' } as any),
    ]
    const wrapper = mountTeaser()

    await wrapper.findAll('[data-testid="hide-received-like"]')[1]!.trigger('click')

    expect(hideReceivedLike).toHaveBeenCalledWith('clike0000000000000000002')
    expect(wrapper.emitted('interaction:selected')).toBeUndefined()
  })

  it('reports only the smiles it displays', () => {
    receivedLikes.value = ['l1', 'l2', 'l3', 'l4', 'l5'].map((id) => like(id, null))
    mountTeaser()

    expect(markReceivedLikesSeen).toHaveBeenCalledExactlyOnceWith(['l1', 'l2', 'l3', 'l4'])
  })

  it('reports nothing in a hidden tab until it becomes visible', async () => {
    setVisibility('hidden')
    receivedLikes.value = [like('l1', null)]
    mountTeaser()

    // A smile arriving by live update while the tab is in the background.
    receivedLikes.value = [like('l2', null), like('l1', null)]
    await nextTick()
    expect(markReceivedLikesSeen).not.toHaveBeenCalled()

    setVisibility('visible')
    await nextTick()
    expect(markReceivedLikesSeen).toHaveBeenCalledExactlyOnceWith(['l2', 'l1'])
  })

  it('reports smiles that appear in the list', async () => {
    mountTeaser()

    receivedLikes.value = [like('l1', null)]
    await nextTick()

    expect(markReceivedLikesSeen).toHaveBeenLastCalledWith(['l1'])
  })
})
