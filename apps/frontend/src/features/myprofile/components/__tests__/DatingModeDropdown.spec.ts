import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

vi.mock('@/assets/icons/interface/heart.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/interface/setting.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/interface/user.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/interface/question.svg', () => ({ default: { template: '<svg />' } }))

import DatingModeDropdown from '../DatingModeDropdown.vue'

const mountDropdown = (isDatingActive: boolean) =>
  mount(DatingModeDropdown, {
    props: { isDatingActive },
    global: {
      mocks: { $t: (k: string) => k },
      stubs: {
        DatingHelpButton: { template: '<div class="dating-help" />' },
        BButton: { template: '<button><slot /></button>' },
        BFormCheckbox: { template: '<label><slot /></label>' },
        BPopover: { template: '<div />' },
      },
    },
  })

describe('DatingModeDropdown', () => {
  it('hides the help button while dating mode is off', () => {
    expect(mountDropdown(false).find('.dating-help').exists()).toBe(false)
  })

  it('shows the help button when dating mode is on', () => {
    expect(mountDropdown(true).find('.dating-help').exists()).toBe(true)
  })
})
