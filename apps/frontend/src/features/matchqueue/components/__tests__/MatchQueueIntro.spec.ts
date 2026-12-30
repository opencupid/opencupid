import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import en from '@shared/i18n/en.json'
import hu from '@shared/i18n/hu.json'

const i18n = vi.hoisted(() => ({ texts: {} as Record<string, any> }))
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string) => key.split('.').reduce((texts, part) => texts[part], i18n.texts),
  }),
}))
vi.mock('@/assets/icons/interface/cards-heart.svg', () => ({ default: { template: '<svg />' } }))

import MatchQueueIntro from '../MatchQueueIntro.vue'

describe('MatchQueueIntro', () => {
  it.each([
    [
      'English',
      en,
      'Smiles you send here are anonymous',
      "They won't know who sent it until they smile back at you.",
      'Got it',
    ],
    [
      'Hungarian',
      hu,
      'Az innen küldött mosolyok névtelenek',
      'Csak akkor derül ki, hogy tőled jött, ha visszamosolyog rád.',
      'Rendben',
    ],
  ])('says in %s that smiles are anonymous', (_language, texts, title, message, button) => {
    i18n.texts = texts
    const wrapper = mount(MatchQueueIntro)

    expect(wrapper.find('h2').text()).toBe(title)
    expect(wrapper.find('p').text()).toBe(message)
    expect(wrapper.find('button').text()).toBe(button)
  })

  it('is dismissed with the button', async () => {
    i18n.texts = en
    const wrapper = mount(MatchQueueIntro)
    await wrapper.find('button').trigger('click')

    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })
})
