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
vi.mock('@/features/publicprofile/components/ProfileMarker.vue', () => ({
  default: { template: '<i />' },
}))
vi.mock('@/assets/icons/interface/cards-heart.svg', () => ({ default: { template: '<i />' } }))

import AnonymousLikeCard from '../AnonymousLikeCard.vue'

describe('AnonymousLikeCard', () => {
  it('links its call to action to the match queue', () => {
    const wrapper = mount(AnonymousLikeCard, {
      global: {
        mocks: { $t: (key: string) => key },
        stubs: {
          BPopover: { template: '<div><slot /></div>' },
          RouterLink: { name: 'RouterLink', props: ['to'], template: '<a><slot /></a>' },
        },
      },
    })

    expect(wrapper.findComponent({ name: 'RouterLink' }).props('to')).toEqual({
      name: 'MatchQueue',
    })
  })
})
