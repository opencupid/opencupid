import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'

vi.mock('@/assets/icons/interface/plus.svg', () => ({ default: { render: () => null } }))
vi.mock('@/assets/icons/interface/post-it.svg', () => ({ default: { render: () => null } }))
vi.mock('@/assets/icons/interface/community.svg', () => ({ default: { render: () => null } }))

import UserContentCreateMenu from '../UserContentCreateMenu.vue'

const TITLE = 'posts.actions.create_cta_title'

// The real BPopover, teleported to <body>, with its show/hide delays and its
// transition, whose hooks set the slot's `visible`.
function mountMenu() {
  const wrapper = mount(UserContentCreateMenu, {
    attachTo: document.body,
    global: { stubs: { transition: false }, mocks: { $t: (k: string) => k } },
  })
  const trigger = wrapper.find(`button[aria-label="${TITLE}"]`)
  const click = async (el: Element) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(1000)
  }
  const expanded = () => trigger.attributes('aria-expanded')
  const tiles = () => [...document.body.querySelectorAll('.popover-body button')]
  return { wrapper, trigger: trigger.element, click, expanded, tiles }
}

describe('UserContentCreateMenu', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // jsdom lays nothing out; with empty boxes Floating UI counts the button
    // as scrolled out of view, and `close-on-hide` shuts the popover at once.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(10, 10, 50, 50)
    )
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(375)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(667)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('opens on a click on "+" and closes on the next one', async () => {
    const { trigger, click, expanded } = mountMenu()
    expect(expanded()).toBe('false')

    await click(trigger)
    expect(expanded()).toBe('true')

    await click(trigger)
    expect(expanded()).toBe('false')
  })

  it("takes the parent's class on its root", () => {
    const wrapper = mount(UserContentCreateMenu, {
      attrs: { class: 'from-parent' },
      global: { mocks: { $t: (k: string) => k } },
    })
    expect(wrapper.find('.from-parent button').exists()).toBe(true)
  })

  it('shows a title and a labelled tile per user-content type, in its tint', async () => {
    const { trigger, click, tiles } = mountMenu()
    await click(trigger)

    expect(document.body.querySelector('.popover-header')!.textContent).toContain(TITLE)
    expect(tiles().map((tile) => tile.textContent!.trim())).toEqual([
      'posts.actions.create_advert_cta_title',
      'posts.actions.create_event_cta_title',
      'posts.actions.create_community_cta_title',
    ])
    expect(tiles().map((tile) => tile.className.match(/btn-\w+-light/)?.[0])).toEqual([
      'btn-post-light',
      'btn-event-light',
      'btn-community-light',
    ])
  })

  it('closes on a click on the close button in its header', async () => {
    const { trigger, click, expanded } = mountMenu()
    await click(trigger)

    await click(document.body.querySelector('.popover-header .btn-close')!)
    expect(expanded()).toBe('false')
  })

  it.each([
    [0, 'create:post'],
    [1, 'create:event'],
    [2, 'create:community'],
  ])('tile %i emits %s and closes the popover', async (index, event) => {
    const { wrapper, trigger, click, expanded, tiles } = mountMenu()
    await click(trigger)

    await click(tiles()[index]!)

    expect(wrapper.emitted(event)).toHaveLength(1)
    expect(expanded()).toBe('false')
  })
})
