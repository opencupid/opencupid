import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, afterAll } from 'vitest'
import { nextTick } from 'vue'
import type { UserContentMetadata } from '@zod/userContent/userContent.dto'
import { pressEscape, stubOffcanvasLayout } from '@/tests/offcanvas'

vi.mock('@/assets/icons/arrows/chevrons-up.svg', () => ({
  default: { template: '<svg class="icon-expand" />' },
}))
vi.mock('@/assets/icons/arrows/chevrons-down.svg', () => ({
  default: { template: '<svg class="icon-collapse" />' },
}))
vi.mock('@/features/shared/ui/PostIt.vue', () => ({
  default: {
    name: 'PostIt',
    props: ['id'],
    template: '<div class="post-it-stub"><slot /></div>',
  },
}))
vi.mock('@/features/events/components/EventTeaser.vue', () => ({
  default: {
    name: 'EventTeaser',
    props: ['item'],
    template: '<div class="event-teaser-stub">{{ item.content }}</div>',
  },
}))
vi.mock('@/features/community/components/CommunityTeaser.vue', () => ({
  default: {
    name: 'CommunityTeaser',
    props: ['item'],
    template: '<div class="community-teaser-stub">{{ item.content }}</div>',
  },
}))
// jsdom has no ResizeObserver; keep the callback so tests can fire it.
let resizeCallback: ((entries: { target: Element }[]) => void) | null = null
vi.stubGlobal(
  'ResizeObserver',
  vi.fn(function (cb: typeof resizeCallback) {
    resizeCallback = cb
    return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
  })
)
afterAll(() => vi.unstubAllGlobals())

vi.mock('@/features/app/components/BottomSheet.vue', () => ({
  default: { template: '<div />' },
}))

import NearbyFeatures from '../NearbyFeatures.vue'
import PostIt from '@/features/shared/ui/PostIt.vue'
import EventTeaser from '@/features/events/components/EventTeaser.vue'
import CommunityTeaser from '@/features/community/components/CommunityTeaser.vue'

const stubs = {
  BOffcanvas: {
    name: 'BOffcanvas',
    props: ['show'],
    template: `<div class="offcanvas offcanvas-stub" v-if="show"><slot name="header" /><slot /></div>`,
  },
  BButton: { template: '<button><slot /></button>' },
}

const profileSummary = {
  id: 'p1',
  publicName: 'Alice',
  profileImages: [],
} as any

function makeItem(
  id: string,
  kind: 'post' | 'event' | 'community',
  content: string,
  tags: UserContentMetadata['tags'] = []
): UserContentMetadata {
  return {
    id,
    kind,
    content,
    postedBy: profileSummary,
    location: { country: 'US' },
    createdAt: new Date('2026-05-13T10:00:00Z'),
    isOwn: false,
    images: [],
    tags,
  }
}

describe('NearbyFeatures', () => {
  it('stays visible when Escape is pressed with the focus in the strip', async () => {
    stubOffcanvasLayout()
    // The real BOffcanvas, which hides itself on Escape by default.
    const wrapper = mount(NearbyFeatures, {
      props: { items: [makeItem('p1', 'post', 'hello')] },
      attachTo: document.body,
      global: { stubs: { transition: false } },
    })
    const strip = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('.nearby-features-panel.show')
      expect(el).not.toBeNull()
      return el!
    })
    strip.focus()
    pressEscape()
    // BOffcanvas hides from a zero-delay timer, then re-renders.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(strip.style.display).not.toBe('none')
    expect(strip.classList).toContain('show')
    wrapper.unmount()
    vi.restoreAllMocks()
  })

  it('renders the right teaser component for each kind', () => {
    const items = [
      makeItem('p1', 'post', 'post body'),
      makeItem('e1', 'event', 'event title'),
      makeItem('c1', 'community', 'community title'),
    ]
    const wrapper = mount(NearbyFeatures, { props: { items }, global: { stubs } })
    expect(wrapper.findComponent(PostIt).exists()).toBe(true)
    expect(wrapper.findComponent(EventTeaser).exists()).toBe(true)
    expect(wrapper.findComponent(CommunityTeaser).exists()).toBe(true)
  })

  it('emits item:select with the full metadata row when a teaser is clicked', async () => {
    const items = [makeItem('p1', 'post', 'hello')]
    const wrapper = mount(NearbyFeatures, { props: { items }, global: { stubs } })
    await wrapper.find('.user-select-none').trigger('click')
    const emitted = wrapper.emitted('item:select')
    expect(emitted).toBeTruthy()
    expect(emitted![0]![0]).toMatchObject({ id: 'p1', kind: 'post' })
  })

  it('exposes tag slugs on the item via the data-tags attribute', () => {
    const items = [
      makeItem('p1', 'post', 'hello', [
        { id: 't1', name: 'Hiking', slug: 'hiking' },
        { id: 't2', name: 'Live Music', slug: 'live-music' },
      ]),
    ]
    const wrapper = mount(NearbyFeatures, { props: { items }, global: { stubs } })
    expect(wrapper.find('.user-select-none').attributes('data-tags')).toBe('hiking live-music')
  })

  it('renders an empty data-tags attribute for an untagged item', () => {
    const items = [makeItem('p1', 'post', 'hello')]
    const wrapper = mount(NearbyFeatures, { props: { items }, global: { stubs } })
    expect(wrapper.find('.user-select-none').attributes('data-tags')).toBe('')
  })

  it('does not render offcanvas when items is empty', () => {
    const wrapper = mount(NearbyFeatures, { props: { items: [] }, global: { stubs } })
    expect(wrapper.find('.offcanvas-stub').exists()).toBe(false)
  })

  describe('height:changed', () => {
    it('reports the panel height while shown', async () => {
      const items = [makeItem('p1', 'post', 'hello')]
      const wrapper = mount(NearbyFeatures, { props: { items }, global: { stubs } })
      await nextTick()
      const panel = wrapper.find('.offcanvas').element as HTMLElement
      Object.defineProperty(panel, 'offsetHeight', { value: 130 })
      resizeCallback!([{ target: panel }])
      await nextTick()
      expect(wrapper.emitted('height:changed')!.at(-1)).toEqual([130])
    })

    it('reports 0 while there is nothing to show', () => {
      const wrapper = mount(NearbyFeatures, { props: { items: [] }, global: { stubs } })
      expect(wrapper.emitted('height:changed')).toEqual([[0]])
    })
  })
})
