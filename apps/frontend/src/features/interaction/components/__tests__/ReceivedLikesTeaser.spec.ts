import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import type { InboxItem } from '@zod/interaction/interaction.dto'

import ReceivedLikesTeaser from '../ReceivedLikesTeaser.vue'

const anonymous = (id: string): InboxItem => ({ id, kind: 'smile', profile: null, isSeen: false })
const named = (id: string): InboxItem => ({
  ...anonymous(id),
  profile: { id: `p-${id}`, publicName: id, profileImages: [], location: { country: '' } },
})

function mountTeaser(items: InboxItem[]) {
  return mount(ReceivedLikesTeaser, {
    props: { items },
    global: {
      mocks: { $t: (k: string, p?: { count: number }) => (p ? `${k}:${p.count}` : k) },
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

describe('ReceivedLikesTeaser', () => {
  it('shows every named smile, one card for all anonymous ones, and counts them all', () => {
    const wrapper = mountTeaser([
      ...['l1', 'l2', 'l3', 'l4', 'l5'].map(named),
      anonymous('l6'),
      anonymous('l7'),
    ])

    expect(wrapper.findAll('.revealed')).toHaveLength(5)
    expect(wrapper.findAll('.anonymous')).toHaveLength(1)
    expect(wrapper.text()).toContain('matches.notifications.you_have_likes:7')
  })

  it('shows no anonymous card when every smile is named', () => {
    expect(
      mountTeaser([named('l1')])
        .find('.anonymous')
        .exists()
    ).toBe(false)
  })

  it('shows a hide button on named cards only', () => {
    const buttons = mountTeaser([named('l1'), anonymous('l2')]).findAll(
      '[data-testid="hide-received-like"]'
    )
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.attributes('aria-label')).toBe('matches.hide_like')
  })

  it('selects the profile of the clicked card', async () => {
    const wrapper = mountTeaser([named('l1'), named('l2')])
    await wrapper.findAll('.revealed')[1]!.trigger('click')
    expect(wrapper.emitted('select:profile')).toEqual([['p-l2']])
  })

  it('hides the clicked smile by its id without selecting the card', async () => {
    const wrapper = mountTeaser([named('l1'), named('l2')])

    await wrapper.findAll('[data-testid="hide-received-like"]')[1]!.trigger('click')

    expect(wrapper.emitted('hide')).toEqual([['l2']])
    expect(wrapper.emitted('select:profile')).toBeUndefined()
  })
})
