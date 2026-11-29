import { mount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'
import type { BrowseListItem } from '@zod/browse/browseList.dto'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k),
  }),
}))
vi.mock('@/assets/icons/arrows/chevrons-down.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/arrows/chevrons-up.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('../BrowseGridCard.vue', () => ({
  default: {
    name: 'BrowseGridCard',
    props: ['item'],
    emits: ['select', 'locate', 'hover'],
    template: '<div class="grid-card-stub" />',
  },
}))
vi.mock('../BrowseGridFilters.vue', () => ({
  default: {
    name: 'BrowseGridFilters',
    props: ['areaName', 'selectedTags', 'availableTags', 'kinds'],
    emits: ['place:select', 'tag:add', 'tag:remove', 'update:kinds'],
    template: '<div class="grid-filters-stub" />',
  },
}))
vi.mock('@/features/app/components/ShareSheet.vue', () => ({
  default: {
    name: 'ShareSheet',
    props: ['open', 'payload'],
    template: '<div class="share-sheet-stub" :data-open="open"><slot /></div>',
  },
}))

import BrowseGridPanel from '../BrowseGridPanel.vue'

const profile = (id: string) =>
  ({ kind: 'profile', distanceKm: 1, profile: { id } }) as unknown as BrowseListItem

const BButton = { template: '<button><slot /></button>' }

function mountPanel(props: Record<string, unknown> = {}) {
  return mount(BrowseGridPanel, {
    props: {
      areaName: null,
      items: [profile('p1'), profile('p2')],
      hasMore: true,
      isLoading: false,
      isLoadingMore: false,
      selectedTags: [{ id: 't1', name: 'hiking', slug: 'hiking' }],
      availableTags: [],
      sharePayload: { title: 't', text: 'x', url: 'https://example.org' },
      kinds: ['profile'],
      ...props,
    },
    global: { stubs: { BButton } },
  })
}

describe('BrowseGridPanel', () => {
  it('shows the area title with the selected tags', () => {
    const wrapper = mountPanel()
    expect(wrapper.find('.grid-summary').text()).toContain('profiles.browse.grid.title')
    expect(wrapper.find('.grid-summary').text()).toContain('#hiking')
  })

  it('names the area in the title when the place is known', () => {
    const wrapper = mountPanel({ areaName: 'Szentendre' })
    expect(wrapper.find('.grid-summary').text()).toContain(
      'profiles.browse.grid.title_named:{"place":"Szentendre"}'
    )
    expect(wrapper.findComponent({ name: 'BrowseGridFilters' }).props('areaName')).toBe(
      'Szentendre'
    )
  })

  it('forwards a picked place', async () => {
    const wrapper = mountPanel()
    const place = { name: 'Budapest', country: 'HU', lat: 47.5, lon: 19.04 }
    await wrapper.findComponent({ name: 'BrowseGridFilters' }).vm.$emit('place:select', place)
    expect(wrapper.emitted('place:select')).toEqual([[place]])
  })

  it('renders a card per item, without a result count', () => {
    const wrapper = mountPanel()
    expect(wrapper.findAll('.grid-card-stub')).toHaveLength(2)
    expect(wrapper.text()).not.toContain('results_count')
  })

  describe('new since', () => {
    const since = '2026-11-03T10:00:00.000Z'

    it('offers to show everyone', async () => {
      const wrapper = mountPanel({ since })

      expect(wrapper.find('.since-summary').text()).toBe('profiles.browse.grid.since_clear')
      await wrapper.find('.since-summary button').trigger('click')
      expect(wrapper.emitted('since:clear')).toHaveLength(1)
    })

    it('says no one new joined, with a way to see everyone, when the list is empty', async () => {
      const wrapper = mountPanel({ since, items: [] })

      const empty = wrapper.find('.grid-empty')
      expect(empty.find('h2').exists()).toBe(false)
      expect(empty.text()).toContain('profiles.browse.grid.since_empty_hint')
      expect(empty.text()).not.toContain('profiles.browse.grid.invite_friend')
      await empty.find('button').trigger('click')
      expect(wrapper.emitted('since:clear')).toHaveLength(1)
    })

    it('offers no "show everyone" button without `since`', () => {
      expect(mountPanel().find('.since-summary').exists()).toBe(false)
    })
  })

  it('forwards card select and locate events with the item', async () => {
    const wrapper = mountPanel()
    const card = wrapper.findAllComponents({ name: 'BrowseGridCard' })[1]!
    await card.vm.$emit('select')
    await card.vm.$emit('locate')
    expect(wrapper.emitted('select')).toEqual([[profile('p2')]])
    expect(wrapper.emitted('locate')).toEqual([[profile('p2')]])
  })

  it('forwards card hover as the item, and null on leave', async () => {
    const wrapper = mountPanel()
    const card = wrapper.findAllComponents({ name: 'BrowseGridCard' })[0]!
    await card.vm.$emit('hover', true)
    await card.vm.$emit('hover', false)
    expect(wrapper.emitted('hover')).toEqual([[profile('p1')], [null]])
  })

  it('shows placeholder cards instead of results while loading', () => {
    const wrapper = mountPanel({ isLoading: true })
    expect(wrapper.findAll('.grid-card-stub')).toHaveLength(0)
    expect(wrapper.findAll('.grid-skeleton')).toHaveLength(6)
  })

  it('appends placeholder cards while loading more', () => {
    const wrapper = mountPanel({ isLoadingMore: true })
    expect(wrapper.findAll('.grid-card-stub')).toHaveLength(2)
    expect(wrapper.findAll('.grid-skeleton')).toHaveLength(4)
  })

  it('shows the empty state with an invite button that opens the share sheet', async () => {
    const wrapper = mountPanel({ items: [], hasMore: false })
    expect(wrapper.find('.grid-empty').text()).toContain('profiles.browse.grid.empty_title')

    await wrapper.find('.grid-empty button').trigger('click')
    expect(wrapper.findComponent({ name: 'ShareSheet' }).props('open')).toBe(true)
  })

  it('emits close from the close button at the end of the header', async () => {
    const wrapper = mountPanel()
    const close = wrapper.find('header > :last-child')
    expect(close.classes()).toContain('btn-close')
    await close.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('passes filter changes through', async () => {
    const wrapper = mountPanel()
    const filters = wrapper.findComponent({ name: 'BrowseGridFilters' })
    const tag = { id: 't2', name: 'vegan', slug: 'vegan' }
    await filters.vm.$emit('tag:add', tag)
    await filters.vm.$emit('update:kinds', ['profile', 'event'])
    expect(wrapper.emitted('tag:add')).toEqual([[tag]])
    expect(wrapper.emitted('update:kinds')).toEqual([[['profile', 'event']]])
  })
})
