import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

vi.mock('@/assets/icons/interface/question.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/features/onboarding/components/MatchPreview.vue', () => ({
  default: { template: '<div class="match-preview" />' },
}))

import DatingHelpButton from '../DatingHelpButton.vue'

const hideTooltip = vi.fn()

const mountButton = () =>
  mount(DatingHelpButton, {
    global: {
      mocks: { $t: (k: string) => k },
      stubs: {
        BTooltip: {
          setup: () => ({ hideTooltip }),
          template:
            '<div><slot name="target" :hide="hideTooltip" /><span class="tip"><slot /></span></div>',
        },
        BButton: { template: '<button><slot /></button>' },
        BModal: { props: ['modelValue'], template: '<div v-if="modelValue"><slot /></div>' },
      },
    },
  })

describe('DatingHelpButton', () => {
  it('labels the button with the tooltip text', () => {
    const wrapper = mountButton()
    expect(wrapper.find('.tip').text()).toBe('profiles.forms.dating_mode_help')
    expect(wrapper.find('button').attributes('aria-label')).toBe('profiles.forms.dating_mode_help')
  })

  it('shows the onboarding match preview only once clicked', async () => {
    const wrapper = mountButton()
    expect(wrapper.find('.match-preview').exists()).toBe(false)
    await wrapper.find('button').trigger('click')
    expect(wrapper.find('.match-preview').exists()).toBe(true)
    expect(hideTooltip).toHaveBeenCalled()
  })
})
