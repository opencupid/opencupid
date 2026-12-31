import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { InboxItem } from '@zod/interaction/interaction.dto'

vi.mock('@/features/images/components/ProfileThumbnail.vue', () => ({
  default: { template: '<i />' },
}))

import MatchesList from '../MatchesList.vue'

const match = (id: string): InboxItem => ({
  id: `like-${id}`,
  kind: 'match',
  profile: { id, publicName: id, profileImages: [], location: { country: '' } },
  isSeen: false,
})

function mountList(items: InboxItem[]) {
  return mount(MatchesList, {
    props: { items },
    global: {
      stubs: {
        BListGroup: { template: '<div><slot /></div>' },
        BListGroupItem: { template: '<div class="match"><slot /></div>' },
      },
    },
  })
}

describe('MatchesList', () => {
  it('lists the given matches in order', () => {
    const wrapper = mountList([match('Anna'), match('Bea')])
    expect(wrapper.findAll('.match').map((m) => m.text())).toEqual(['Anna', 'Bea'])
  })

  it('selects the profile of the clicked match', async () => {
    const wrapper = mountList([match('Anna'), match('Bea')])
    await wrapper.findAll('.match')[1]!.trigger('click')
    expect(wrapper.emitted('select:profile')).toEqual([['Bea']])
  })
})
