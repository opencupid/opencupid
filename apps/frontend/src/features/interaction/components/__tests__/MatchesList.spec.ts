import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import type { InteractionEdge } from '@zod/interaction/interaction.dto'

const markMatchesSeen = vi.fn()

vi.mock('../../composables/useInteractionsViewModel', () => ({
  useInteractionsViewModel: () => ({ markMatchesSeen }),
}))
vi.mock('@/features/images/components/ProfileThumbnail.vue', () => ({
  default: { template: '<i />' },
}))

import MatchesList from '../MatchesList.vue'

function match(id: string, isNew = true): InteractionEdge {
  return {
    profile: { id, publicName: id, profileImages: [], location: { country: '' } },
    isMatch: true,
    isNew,
    isAnonymous: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function mountList(edges: InteractionEdge[]) {
  return mount(MatchesList, {
    props: { edges },
    global: {
      stubs: {
        BListGroup: { template: '<div><slot /></div>' },
        BListGroupItem: { template: '<div class="match"><slot /></div>' },
      },
    },
  })
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  document.dispatchEvent(new Event('visibilitychange'))
}

enableAutoUnmount(afterEach)

describe('MatchesList', () => {
  beforeEach(() => {
    markMatchesSeen.mockReset()
    setVisibility('visible')
  })

  it('lists new matches and reports them as seen', () => {
    const wrapper = mountList([match('Anna'), match('Bea', false)])

    expect(wrapper.findAll('.match').map((m) => m.text())).toEqual(['Anna'])
    expect(markMatchesSeen).toHaveBeenCalledOnce()
  })

  it('reports nothing when it lists nobody', () => {
    mountList([match('Bea', false)])
    expect(markMatchesSeen).not.toHaveBeenCalled()
  })

  it('reports again when a match arrives', async () => {
    const wrapper = mountList([match('Anna')])
    await wrapper.setProps({ edges: [match('Cili'), match('Anna')] })
    expect(markMatchesSeen).toHaveBeenCalledTimes(2)
  })

  it('in a hidden tab, reports only on return to it', async () => {
    setVisibility('hidden')
    mountList([match('Anna')])
    expect(markMatchesSeen).not.toHaveBeenCalled()

    setVisibility('visible')
    await nextTick()
    expect(markMatchesSeen).toHaveBeenCalledOnce()
  })
})
