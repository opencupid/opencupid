import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
vi.mock('@/assets/icons/emojis/smiling-emoji.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/interface/cross.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/interface/heart-filled.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/interface/hide.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/arrows/arrow-single-left.svg', () => ({
  default: { template: '<svg />' },
}))
vi.mock('@/assets/icons/arrows/arrow-single-right.svg', () => ({
  default: { template: '<svg />' },
}))
const empty = vi.hoisted(() => ({ default: { template: '<div />' } }))
vi.mock('@/features/shared/profiledisplay/GenderPronounLabel.vue', () => empty)
vi.mock('@/features/shared/profiledisplay/RelationshipTags.vue', () => empty)
vi.mock('@/features/shared/profiledisplay/LanguageList.vue', () => empty)
vi.mock('@/features/shared/profiledisplay/TagList.vue', () => empty)
vi.mock('@/features/shared/profiledisplay/LocationLabel.vue', () => empty)
vi.mock('@/features/images/components/BlurhashImage.vue', () => ({
  default: { template: '<img class="photo" />' },
}))
vi.mock('vue3-carousel', () => ({
  Carousel: {
    name: 'Carousel',
    template: '<div><slot /><slot name="addons" /></div>',
    props: ['modelValue', 'touchDrag', 'mouseDrag'],
  },
  Slide: { template: '<div class="slide"><slot /></div>' },
  Navigation: { template: '<div />' },
  Pagination: { template: '<div />' },
}))

import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import { drag, pointer } from '../../__tests__/pointer'
import MatchQueueCard from '../MatchQueueCard.vue'

const item = (smiledAtMe = false) =>
  ({
    profile: {
      id: 'anna',
      publicName: 'Anna',
      isDatingActive: true,
      languages: [],
      tags: [],
      location: { country: 'HU' },
      introSocial: 'social intro',
      introDating: 'dating intro',
      profileImages: [0, 1].map((position) => ({ position, variants: [] })),
    },
    smiledAtMe,
  }) as unknown as MatchQueueItem

async function mountCard(smiledAtMe?: boolean) {
  const wrapper = mount(MatchQueueCard, {
    props: { item: item(smiledAtMe) },
    global: {
      mocks: { $t: (k: string) => k },
      provide: { viewerProfile: ref(null) },
    },
  })
  await nextTick() // the swipe listeners are attached after the mount
  return wrapper
}

beforeEach(() => {
  setActivePinia(createPinia())
  useOwnerProfileStore().profile = { id: 'me', hasFace: true } as any
})

afterEach(() => {
  vi.useRealTimers()
})

describe('MatchQueueCard', () => {
  it('shows the full profile', async () => {
    const text = (await mountCard()).text()

    expect(text).toContain('Anna')
    expect(text).toContain('social intro')
    expect(text).toContain('dating intro')
  })

  it('says that they smiled only for a named smile', async () => {
    expect((await mountCard(true)).text()).toContain('interactions.they_liked_you')
    expect((await mountCard(false)).html()).not.toContain('interactions.they_liked_you')
  })

  it('offers pass and smile, by name, and nothing else', async () => {
    const buttons = (await mountCard()).findAll('button')

    expect(buttons.map((b) => b.attributes('aria-label'))).toEqual([
      'interactions.pass_button_title',
      'interactions.send_a_like',
    ])
  })

  it.each([
    [0, 'pass'],
    [1, 'smile'],
  ] as const)(
    'button %i and the keyboard wait until the card has been up for 400 ms',
    async (index, event) => {
      vi.useFakeTimers()
      const wrapper = await mountCard()
      const button = wrapper.findAll('button')[index]!

      vi.advanceTimersByTime(399)
      await button.trigger('click')
      wrapper.vm.answer(event)
      expect(wrapper.emitted(event)).toBeUndefined()
      expect(button.attributes('disabled')).toBeUndefined()
      expect(button.attributes('aria-disabled')).toBeUndefined()

      vi.advanceTimersByTime(1)
      await button.trigger('click')
      wrapper.vm.answer(event)
      expect(wrapper.emitted(event)).toHaveLength(2)
    }
  )

  it.each([
    [0, 'pass'],
    [1, 'smile'],
  ])('button %i emits %s', async (index, event) => {
    vi.useFakeTimers()
    const wrapper = await mountCard()
    vi.advanceTimersByTime(400)
    await wrapper.findAll('button')[index]!.trigger('click')

    expect(Object.keys(wrapper.emitted())).toContain(event)
    expect(wrapper.emitted(event)).toHaveLength(1)
  })

  it.each([
    [320, 'smile'],
    [80, 'pass'],
  ])('a swipe to x = %i emits %s', async (x, event) => {
    const wrapper = await mountCard()
    drag(wrapper.find('.photo').element, [200, 50], [x, 50])

    expect(wrapper.emitted(event)).toHaveLength(1)
  })

  it('a sideways drag on the photo moves the card and leaves the photo alone', async () => {
    const wrapper = await mountCard()
    const carousel = wrapper.findComponent({ name: 'Carousel' })
    const photo = wrapper.find('.photo')

    pointer(photo.element, 'pointerdown', [200, 50])
    pointer(photo.element, 'pointermove', [260, 50])
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.card-surface').attributes('style')).toContain('translateX(60px)')
    pointer(photo.element, 'pointerup', [260, 50])
    await photo.trigger('click')

    expect(carousel.props('modelValue')).toBe(0)
    expect(carousel.props('touchDrag')).toBe(false)
    expect(wrapper.emitted('smile')).toBeUndefined()

    // A tap still changes the photo.
    await new Promise((resolve) => setTimeout(resolve))
    pointer(photo.element, 'pointerdown', [200, 50])
    pointer(photo.element, 'pointerup', [200, 50])
    await photo.trigger('click', { clientX: 200 })
    expect(carousel.props('modelValue')).toBe(1)
  })

  it('a slightly shaky tap still changes the photo after a scroll', async () => {
    const wrapper = await mountCard()
    const photo = wrapper.find('.photo')
    pointer(photo.element, 'pointerdown', [200, 50])
    pointer(photo.element, 'pointermove', [200, 70])
    pointer(photo.element, 'pointercancel', [200, 70])

    drag(photo.element, [200, 50], [201, 50])
    await photo.trigger('click', { clientX: 201 })

    expect(wrapper.findComponent({ name: 'Carousel' }).props('modelValue')).toBe(1)
  })

  it('labels the stamps', async () => {
    const wrapper = await mountCard()

    expect(wrapper.find('.stamp-smile').text()).toBe('match_queue.smile_stamp')
    expect(wrapper.find('.stamp-pass').text()).toBe('interactions.pass_button_title')
  })

  it('stamps the card with what letting go would do', async () => {
    const wrapper = await mountCard()
    const el = wrapper.find('.card-surface').element
    const stamp = (name: string) =>
      Number((wrapper.find(`.stamp-${name}`).element as HTMLElement).style.opacity)
    expect([stamp('smile'), stamp('pass')]).toEqual([0, 0])

    pointer(el, 'pointerdown', [200, 50])
    pointer(el, 'pointermove', [250, 50])
    await wrapper.vm.$nextTick()
    expect([stamp('smile'), stamp('pass')]).toEqual([0.5, 0])

    pointer(el, 'pointermove', [50, 50])
    await wrapper.vm.$nextTick()
    expect([stamp('smile'), stamp('pass')]).toEqual([0, 1])
  })
})
