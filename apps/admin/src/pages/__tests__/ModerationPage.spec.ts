import { mount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../components/ProfileTrustPanel.vue', () => ({
  default: { template: '<div data-testid="trust-panel" />' },
}))
vi.mock('../../components/UserContentModerationPanel.vue', () => ({
  default: { template: '<div data-testid="content-panel" />' },
}))

import ModerationPage from '../ModerationPage.vue'

describe('ModerationPage', () => {
  it('opens on the Profile tab', () => {
    const wrapper = mount(ModerationPage)
    const tabs = wrapper.findAll('.nav-tabs .nav-link')

    expect(tabs.map((t) => t.text())).toEqual(['Profile', 'User content'])
    expect(tabs[0]!.classes()).toContain('active')
    expect(wrapper.find('[data-testid="trust-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="content-panel"]').exists()).toBe(false)
  })

  it('switches to the User content tab', async () => {
    const wrapper = mount(ModerationPage)
    const tabs = wrapper.findAll('.nav-tabs .nav-link')

    await tabs[1]!.trigger('click')

    expect(tabs[1]!.classes()).toContain('active')
    expect(tabs[0]!.classes()).not.toContain('active')
    expect(wrapper.find('[data-testid="trust-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="content-panel"]').exists()).toBe(true)
  })
})
