import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { OwnerProfile } from '@zod/profile/profile.dto'

const icon = vi.hoisted(() => (name: string) => ({
  default: { template: `<svg data-icon="${name}" />` },
}))
vi.mock('@/assets/icons/interface/message.svg', () => icon('message'))
vi.mock('@/assets/icons/interface/user.svg', () => icon('user'))
vi.mock('@/assets/icons/interface/cards-heart.svg', () => icon('cards'))
vi.mock('@/features/userContent/components/UserContentCreateMenu.vue', () => icon('create'))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import { useMatchQueueStore } from '@/features/matchqueue/stores/matchQueueStore'
import NotificationDot from '@/features/shared/ui/NotificationDot.vue'
import OwnerDrawerControls from '../OwnerDrawerControls.vue'

const hideTooltip = vi.fn()

const mountControls = () =>
  mount(OwnerDrawerControls, {
    global: {
      stubs: {
        BButton: { template: '<button><slot /></button>' },
        // Like the real one, a placeholder span comes before the target.
        BTooltip: {
          setup: () => ({ hideTooltip }),
          template:
            '<span /><slot name="target" :hide="hideTooltip" /><span class="tip"><slot /></span>',
        },
      },
      mocks: { $t: (key: string) => key },
    },
  })

const setDating = (isDatingActive: boolean) => {
  useOwnerProfileStore().profile = { id: 'me', isDatingActive } as OwnerProfile
}

const MATCHES = 'button[aria-label="nav.matches"]'

describe('OwnerDrawerControls: matches button', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('is there only while dating is on', async () => {
    const wrapper = mountControls()
    expect(wrapper.find(MATCHES).exists()).toBe(false) // profile not loaded yet

    setDating(false)
    await wrapper.vm.$nextTick()
    expect(wrapper.find(MATCHES).exists()).toBe(false)

    setDating(true)
    await wrapper.vm.$nextTick()
    expect(wrapper.find(MATCHES).find('[data-icon="cards"]').exists()).toBe(true)
  })

  it('has a dot while someone is new', async () => {
    setDating(true)
    const wrapper = mountControls()
    const dot = () => wrapper.find(MATCHES).findComponent(NotificationDot).props('show')
    expect(dot()).toBe(false)

    useMatchQueueStore().hasNew = true
    await wrapper.vm.$nextTick()

    expect(dot()).toBe(true)
  })

  it('asks to open the matches', async () => {
    setDating(true)
    const wrapper = mountControls()
    await wrapper.find(MATCHES).trigger('click')

    expect(wrapper.emitted('open:matches')).toHaveLength(1)
  })
})

describe('OwnerDrawerControls: panel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('stacks avatar, inbox, matches and create in that order', () => {
    setDating(true)
    // Skip the tooltips' own spans.
    const cells = Array.from<Element>(mountControls().element.children).filter(
      (el) => el.tagName !== 'SPAN'
    )

    expect(
      cells.map((el) => el.getAttribute('aria-label') ?? el.getAttribute('data-icon'))
    ).toEqual(['nav.profile', 'nav.inbox', 'nav.matches', 'create'])
  })

  it.each([
    ['nav.profile', 'open:profile'],
    ['nav.inbox', 'open:inbox'],
  ])('clicking %s emits %s', async (label, event) => {
    const wrapper = mountControls()
    await wrapper.find(`button[aria-label="${label}"]`).trigger('click')

    expect(wrapper.emitted(event)).toHaveLength(1)
  })
})

describe('OwnerDrawerControls: tooltips', () => {
  const CONTROLS = [
    ['nav.profile', 'button[aria-label="nav.profile"]'],
    ['nav.inbox', 'button[aria-label="nav.inbox"]'],
    ['nav.matches', MATCHES],
    ['posts.actions.create_cta_title', '[data-icon="create"]'],
  ]

  beforeEach(() => {
    setActivePinia(createPinia())
    hideTooltip.mockClear()
    setDating(true)
  })

  it('gives every control a tooltip with its label', () => {
    const tips = mountControls().findAll('.tip')

    expect(tips.map((tip) => tip.text())).toEqual(CONTROLS.map(([key]) => key))
  })

  it.each(CONTROLS)('clicking %s hides its tooltip', async (_key, selector) => {
    await mountControls().find(selector).trigger('click')

    expect(hideTooltip).toHaveBeenCalledOnce()
  })
})
