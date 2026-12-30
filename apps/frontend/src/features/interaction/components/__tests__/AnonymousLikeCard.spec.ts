import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'

vi.mock('pinia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pinia')>()),
  storeToRefs: (store: unknown) => store,
}))
vi.mock('@/features/myprofile/stores/ownerProfileStore', () => ({
  useOwnerProfileStore: () => ({ datingPrefs: ref({ prefGender: [] }) }),
}))

import AnonymousLikeCard from '../AnonymousLikeCard.vue'

describe('AnonymousLikeCard', () => {
  it('links straight to the match queue, with a tooltip', () => {
    const wrapper = mount(AnonymousLikeCard, {
      global: {
        mocks: { $t: (key: string) => key },
        stubs: {
          AnonymousProfileChip: true,
          BTooltip: {
            setup: () => ({ hideTooltip: () => {} }),
            template:
              '<div><slot name="target" :hide="hideTooltip" /><span class="tip"><slot /></span></div>',
          },
          RouterLink: { name: 'RouterLink', props: ['to'], template: '<a><slot /></a>' },
        },
      },
    })

    const link = wrapper.findComponent({ name: 'RouterLink' })
    expect(link.props('to')).toEqual({ name: 'MatchQueue' })
    expect(link.attributes('aria-label')).toBe('matches.anonymous_like_hint_cta')
    expect(wrapper.find('.tip').text()).toBe('matches.anonymous_like_hint_cta')
  })
})
