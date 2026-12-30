import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import CloseAccountDialog from '../CloseAccountDialog.vue'

function mountDialog() {
  return mount(CloseAccountDialog, {
    props: { modelValue: true },
    global: {
      mocks: { $t: (k: string) => k },
      stubs: {
        BModal: {
          name: 'BModal',
          props: ['show', 'noFooter'],
          emits: ['ok', 'cancel', 'hidden'],
          template:
            '<div><slot /><button v-if="!noFooter" data-testid="ok-btn" @click="$emit(\'ok\', $event)" /></div>',
        },
      },
    },
  })
}

describe('CloseAccountDialog', () => {
  it('asks for confirmation without any input', () => {
    const wrapper = mountDialog()
    expect(wrapper.text()).toContain('settings.close_account_dialog_message')
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('on confirm, emits once and tells the user to check their email', async () => {
    const wrapper = mountDialog()
    await wrapper.find('[data-testid="ok-btn"]').trigger('click')

    expect(wrapper.emitted('confirm')).toHaveLength(1)
    expect(wrapper.text()).toContain('settings.close_account_check_email')
    expect(wrapper.find('[data-testid="ok-btn"]').exists()).toBe(false)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('asks again when reopened', async () => {
    const wrapper = mountDialog()
    await wrapper.find('[data-testid="ok-btn"]').trigger('click')
    await wrapper.findComponent({ name: 'BModal' }).vm.$emit('hidden')
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    expect(wrapper.text()).toContain('settings.close_account_dialog_message')
  })
})
