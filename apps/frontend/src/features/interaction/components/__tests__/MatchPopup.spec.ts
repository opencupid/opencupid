import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'

const context = ref<{ canMessage: boolean } | undefined>()
const markInboxSeen = vi.fn()
vi.mock('../../composables/useInteractionsViewModel', () => ({
  useInteractionsViewModel: () => ({ contextFor: () => context, markInboxSeen }),
}))
vi.mock('../MatchPair.vue', () => ({
  default: { name: 'MatchPair', props: ['left', 'right'], template: '<div />' },
}))
vi.mock('@/features/messaging/components/ContactFormPanel.vue', () => ({
  default: {
    name: 'ContactFormPanel',
    emits: ['sent', 'submitted'],
    template: '<form class="contact-form" />',
  },
}))

import MatchPopup from '../MatchPopup.vue'

const mountPopup = (show = true) =>
  mount(MatchPopup, {
    props: {
      show,
      profile: { id: 'anna', publicName: 'Anna' } as any,
      match: { isMatch: true, matchId: 'm1', from: { id: 'me' }, to: { id: 'anna' } } as any,
    },
    global: {
      stubs: { BModal: { template: '<div><slot /></div>' } },
      mocks: { $t: (k: string) => k },
    },
  })

beforeEach(() => {
  context.value = { canMessage: true }
  markInboxSeen.mockClear()
})

describe('MatchPopup', () => {
  it('reports the match as seen once it is shown, not while it waits its turn', async () => {
    const wrapper = mountPopup(false)
    expect(markInboxSeen).not.toHaveBeenCalled()

    await wrapper.setProps({ show: true })

    expect(markInboxSeen).toHaveBeenCalledExactlyOnceWith(['m1'])
  })

  it('shows the two people who matched', () => {
    const pair = mountPopup().findComponent({ name: 'MatchPair' })
    expect(pair.props()).toEqual({ left: { id: 'me' }, right: { id: 'anna' } })
  })

  it.each([
    ['is unknown', undefined],
    ['forbids messages', { canMessage: false }],
  ])('can be closed, without a message form, when the context %s', async (_case, value) => {
    context.value = value
    const wrapper = mountPopup()
    expect(wrapper.find('.contact-form').exists()).toBe(false)
    expect(wrapper.find('button').text()).toBe('interactions.cancel_button')

    await wrapper.find('button').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('offers a message form and a way out when a message can be sent', async () => {
    const wrapper = mountPopup()
    expect(wrapper.find('.contact-form').exists()).toBe(true)

    await wrapper.find('button').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('hides the way out while the sent message is confirmed, then closes itself', async () => {
    const wrapper = mountPopup()
    const form = wrapper.findComponent({ name: 'ContactFormPanel' })
    form.vm.$emit('submitted')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('button').exists()).toBe(false)

    form.vm.$emit('sent')

    expect(wrapper.emitted('messaged')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})

// The real BModal, which can hide itself without telling MatchPopup.
describe('MatchPopup in its modal', () => {
  let wrapper: ReturnType<typeof mountPopup>
  const dialog = () => document.querySelector<HTMLElement>('.modal')!
  // BModal emits `hide` at once, long before it has left the page.
  const modal = () => wrapper.findComponent({ name: 'BModal' })

  beforeEach(async () => {
    wrapper = mount(MatchPopup, {
      attachTo: document.body,
      props: {
        show: true,
        profile: { id: 'anna', publicName: 'Anna' } as any,
        match: { isMatch: true, matchId: 'm1', from: { id: 'me' }, to: { id: 'anna' } } as any,
      },
      global: { stubs: { transition: false }, mocks: { $t: (k: string) => k } },
    })
    // Longer than the default second, which a busy full run can exceed.
    await vi.waitFor(() => expect(modal().emitted('shown')).toBeDefined(), { timeout: 5000 })
  })

  afterEach(() => {
    wrapper.unmount()
  })

  it('stays open on Escape; its button closes it', async () => {
    const button = dialog().querySelector('button')!
    button.focus()
    expect(document.activeElement).toBe(button)
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(modal().emitted('hide-prevented')).toHaveLength(1)
    expect(modal().emitted('hide')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()

    button.click()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('stays open on a click beside it', () => {
    dialog().dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
    document.querySelector<HTMLElement>('.modal-backdrop')!.click()

    expect(modal().emitted('hide-prevented')).toHaveLength(2)
    expect(modal().emitted('hide')).toBeUndefined()
  })
})
