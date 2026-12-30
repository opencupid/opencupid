import { afterEach, vi, describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'

vi.mock('@/lib/i18n', () => ({
  useI18n: () => ({
    t: (k: string) => k,
    locale: { value: 'en' },
  }),
}))

// vitest doesn't run vite-svg-loader, so *.svg imports resolve to URL
// strings instead of Vue components. Provide no-op Vue components so the
// imports inside MapLayerControl render cleanly under jsdom. vi.mock is
// hoisted, so each factory is fully self-contained.
vi.mock('@/assets/icons/interface/layer.svg', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ render: () => h('svg') }) }
})
vi.mock('@/assets/icons/interface/user.svg', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ render: () => h('svg') }) }
})
vi.mock('@/assets/icons/interface/post-it.svg', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ render: () => h('svg') }) }
})
vi.mock('@/assets/icons/interface/calendar.svg', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ render: () => h('svg') }) }
})
vi.mock('@/assets/icons/interface/community.svg', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ render: () => h('svg') }) }
})

import MapLayerControl from '../MapLayerControl.vue'
import type { UserContentKind } from '@shared/maps'

function mountWith(modelValue: UserContentKind[]) {
  // The popover is teleported to <body>; stubbed so the wrapper can see it.
  return mount(MapLayerControl, {
    props: { modelValue },
    global: { stubs: { teleport: true } },
  })
}

function toggles(wrapper: ReturnType<typeof mountWith>) {
  // BFormCheckbox renders an <input type="checkbox"> per toggle.
  // setValue() simulates a real user toggle: it flips the input's
  // checked state and dispatches `change`, which is what BFormCheckbox
  // listens to in order to emit update:modelValue.
  const inputs = wrapper.findAll('input[type="checkbox"]')
  if (inputs.length !== 4) throw new Error(`expected 4 toggles, got ${inputs.length}`)
  return { people: inputs[0]!, posts: inputs[1]!, events: inputs[2]!, communities: inputs[3]! }
}

describe('MapLayerControl', () => {
  it('renders all layer toggles with translation keys', () => {
    const wrapper = mountWith(['profile', 'post', 'event', 'community'])
    const text = wrapper.text()
    expect(text).toContain('map.layer_control.people')
    expect(text).toContain('map.layer_control.posts')
    expect(text).toContain('map.layer_control.events')
    expect(text).toContain('map.layer_control.communities')
  })

  it('has a labelled trigger button', () => {
    const wrapper = mountWith(['profile'])
    const trigger = wrapper.find('button[aria-label="map.layer_control.aria_label"]')
    expect(trigger.classes()).toContain('tool-panel-cell')
  })

  it('emits update:modelValue without "profile" when the people toggle is unchecked while selected', async () => {
    const wrapper = mountWith(['profile', 'post', 'event', 'community'])
    await toggles(wrapper).people.setValue(false)
    expect(wrapper.emitted('update:modelValue')).toEqual([[['post', 'event', 'community']]])
  })

  it('emits update:modelValue without "post" when the posts toggle is unchecked while selected', async () => {
    const wrapper = mountWith(['profile', 'post', 'event', 'community'])
    await toggles(wrapper).posts.setValue(false)
    expect(wrapper.emitted('update:modelValue')).toEqual([[['profile', 'event', 'community']]])
  })

  it('emits update:modelValue without "event" when the events toggle is unchecked while selected', async () => {
    const wrapper = mountWith(['profile', 'post', 'event', 'community'])
    await toggles(wrapper).events.setValue(false)
    expect(wrapper.emitted('update:modelValue')).toEqual([[['profile', 'post', 'community']]])
  })

  it('emits update:modelValue without "community" when the communities toggle is unchecked while selected', async () => {
    const wrapper = mountWith(['profile', 'post', 'event', 'community'])
    await toggles(wrapper).communities.setValue(false)
    expect(wrapper.emitted('update:modelValue')).toEqual([[['profile', 'post', 'event']]])
  })

  it('emits update:modelValue adding "profile" when the people toggle is checked while unselected', async () => {
    const wrapper = mountWith(['post', 'event', 'community'])
    await toggles(wrapper).people.setValue(true)
    expect(wrapper.emitted('update:modelValue')).toEqual([
      [['post', 'event', 'community', 'profile']],
    ])
  })

  it('emits update:modelValue adding "event" when the events toggle is checked while unselected', async () => {
    const wrapper = mountWith(['post', 'profile', 'community'])
    await toggles(wrapper).events.setValue(true)
    expect(wrapper.emitted('update:modelValue')).toEqual([
      [['post', 'profile', 'community', 'event']],
    ])
  })

  it('emits update:modelValue adding "community" when the communities toggle is checked while unselected', async () => {
    const wrapper = mountWith(['post', 'profile', 'event'])
    await toggles(wrapper).communities.setValue(true)
    expect(wrapper.emitted('update:modelValue')).toEqual([
      [['post', 'profile', 'event', 'community']],
    ])
  })

  it('disables the only-selected toggle so it cannot be unchecked', () => {
    const wrapper = mountWith(['profile'])
    const { people, posts, events, communities } = toggles(wrapper)
    expect(people.attributes('disabled')).toBeDefined()
    expect(posts.attributes('disabled')).toBeUndefined()
    expect(events.attributes('disabled')).toBeUndefined()
    expect(communities.attributes('disabled')).toBeUndefined()
  })
})

describe('MapLayerControl flyout', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  // The real BPopover, teleported to <body>, with its show/hide delays and
  // its transition, whose hooks set the slot's `visible`.
  function mountAttached() {
    vi.useFakeTimers()
    // jsdom lays nothing out; with empty boxes Floating UI counts the button
    // as scrolled out of view, and `close-on-hide` shuts the flyout at once.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(10, 10, 50, 50)
    )
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(375)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(667)
    const wrapper = mount(MapLayerControl, {
      props: { modelValue: ['profile', 'post'] as UserContentKind[] },
      attachTo: document.body,
      global: { stubs: { transition: false } },
    })
    const trigger = wrapper.find('button[aria-label="map.layer_control.aria_label"]')
    const click = async (el: Element) => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1000)
    }
    const expanded = () => trigger.attributes('aria-expanded')
    return { wrapper, trigger: trigger.element, click, expanded }
  }

  it('opens on a click on its button and closes on the next one', async () => {
    const { trigger, click, expanded } = mountAttached()
    expect(expanded()).toBe('false')

    await click(trigger)
    expect(expanded()).toBe('true')

    await click(trigger)
    expect(expanded()).toBe('false')
  })

  it('stays open while layers are chosen and does not close by itself', async () => {
    const { wrapper, trigger, click, expanded } = mountAttached()
    await click(trigger)

    await click(document.body.querySelector('.popover input[type="checkbox"]')!)
    expect(wrapper.emitted('update:modelValue')).toEqual([[['post']]])

    await vi.advanceTimersByTimeAsync(10_000)
    expect(expanded()).toBe('true')
  })

  it('closes on a click outside', async () => {
    const { trigger, click, expanded } = mountAttached()
    await click(trigger)

    await click(document.body)
    expect(expanded()).toBe('false')
  })

  it('closes on a click on the close button in its header', async () => {
    const { trigger, click, expanded } = mountAttached()
    await click(trigger)

    await click(document.body.querySelector('.popover-header .btn-close')!)
    expect(expanded()).toBe('false')
  })
})
