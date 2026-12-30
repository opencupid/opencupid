import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/assets/icons/interface/send.svg', () => ({
  default: { template: '<i class="icon-send" />' },
}))

import SendButton from '../SendButton.vue'
import { useLocalStore } from '@/store/localStore'

function mountButton(disabled = false) {
  const wrapper = mount(SendButton, {
    props: { label: 'Send', disabled },
    attrs: { class: 'ms-auto', 'aria-label': 'Send it' },
    global: { mocks: { $t: (k: string) => k } },
  })
  const [send, toggle] = wrapper.findAll('button')
  return { wrapper, send: send!, toggle: toggle! }
}

describe('SendButton', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('is one button group, placed by its parent', () => {
    expect(mountButton().wrapper.classes()).toEqual(
      expect.arrayContaining(['btn-group', 'ms-auto'])
    )
  })

  it('sends from the main button, not from the menu toggle', async () => {
    const { wrapper, send, toggle } = mountButton()
    expect(send.text()).toBe('Send')
    expect(send.attributes('aria-label')).toBe('Send it')

    await toggle.trigger('click')
    expect(wrapper.emitted('send')).toBeUndefined()

    await send.trigger('click')
    expect(wrapper.emitted('send')).toHaveLength(1)
  })

  it('keeps the menu available while sending is disabled', () => {
    const { send, toggle } = mountButton(true)
    expect(send.attributes('disabled')).toBeDefined()
    expect(toggle.attributes('disabled')).toBeUndefined()
  })

  it('switches the send mode from the menu, and the icon with it', async () => {
    const { wrapper, send } = mountButton()
    expect(send.find('.icon-send').exists()).toBe(true)

    await wrapper.findAll('.dropdown-item')[0]!.trigger('click')

    expect(useLocalStore().getSendMode).toBe('enter')
    expect(send.find('.icon-send').exists()).toBe(false)
    expect(send.find('[data-icon="arrow-turn-down"]').exists()).toBe(true)
  })
})
