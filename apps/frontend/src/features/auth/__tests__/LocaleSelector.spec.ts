import { mount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
vi.mock('@/store/i18nStore', () => ({
  useI18nStore: () => ({
    currentLanguage: 'en',
    getAvailableLocalesWithLabels: () => [
      { value: 'en', label: 'English' },
      { value: 'de', label: 'Deutsch' },
    ],
  }),
}))

import LocaleSelector from '../../shared/ui/LocaleSelector.vue'

describe('LocaleSelector', () => {
  it('emits selected locale when clicked', async () => {
    const wrapper = mount(LocaleSelector, {
      global: {
        mocks: {
          $t: (k: string) => k,
        },
      },
    })
    const link = wrapper.find('a')
    expect(link.exists()).toBe(true)
    await link.trigger('click')
    expect(wrapper.emitted('language:select')).toEqual([['de']])
  })
  it('does not render a translation help link', () => {
    const wrapper = mount(LocaleSelector, {
      global: { mocks: { $t: (k: string) => k } },
    })
    expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['Deutsch'])
    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false)
  })
})
