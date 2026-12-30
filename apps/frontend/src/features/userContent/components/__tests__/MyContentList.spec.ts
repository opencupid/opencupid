import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { Tolgee, VueTolgee } from '@tolgee/vue'
import { FormatIcu } from '@tolgee/format-icu'
import en from '@shared/i18n/en.json'
import hu from '@shared/i18n/hu.json'

const useInfiniteScroll = vi.hoisted(() => vi.fn())
vi.mock('@vueuse/core', async (original) => ({
  ...(await original<typeof import('@vueuse/core')>()),
  useInfiniteScroll,
}))
vi.mock('../ContentCard.vue', () => ({
  default: { props: ['item', 'showDetails'], template: '<div class="card-stub" />' },
}))
vi.mock('@/features/posts/components/OwnerToolbar.vue', () => ({
  default: {
    name: 'OwnerToolbar',
    props: ['isVisible', 'disabled'],
    template: '<div class="toolbar-stub" />',
  },
}))
vi.mock('@/features/posts/components/PostPlaceholdersGrid.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('@/lib/api', () => ({ api: {}, safeApiCall: vi.fn() }))

import MyContentList from '../MyContentList.vue'
import { useUserContentStore } from '../../stores/userContentStore'

const fetchMyContent = vi.fn()
const flaggedAt = new Date('2026-12-30T12:00:00Z')

function mountWith(item: Record<string, unknown>, locale = 'en') {
  const store = useUserContentStore()
  store.fetchMyContent = fetchMyContent
  store.isInitialized = true
  store.myContent = [
    { id: 'c1', kind: 'post', isVisible: true, isModerated: false, ...item } as any,
  ]
  // The app's formatter with the shipped strings, so interpolation is the real one.
  const tolgee = Tolgee().use(FormatIcu()).init({ language: locale, staticData: { en, hu } })
  return mount(MyContentList, { global: { plugins: [[VueTolgee, { tolgee }]] } })
}

const blocked = (reason: string) => ({ isModerated: true, moderation: { reason, flaggedAt } })
const NOTICE = '[data-testid="moderation-notice"]'

beforeEach(() => {
  setActivePinia(createPinia())
  fetchMyContent.mockReset().mockResolvedValue({ success: true, data: { items: [] } })
})

describe('MyContentList moderation', () => {
  it('tells the author when and why an item was blocked, and disables its toolbar', () => {
    const wrapper = mountWith(blocked('spam'))

    expect(wrapper.get(NOTICE).text()).toBe('Blocked by a moderator on Dec 30, 2026. Reason: spam')
    expect(wrapper.getComponent({ name: 'OwnerToolbar' }).props('disabled')).toBe(true)
    expect(wrapper.get('.card-stub').classes()).toContain('opacity-50')
  })

  it('is translated to Hungarian', () => {
    const date = new Intl.DateTimeFormat('hu', { dateStyle: 'medium' }).format(flaggedAt)

    expect(mountWith(blocked('spam'), 'hu').get(NOTICE).text()).toBe(
      `Moderátor letiltotta: ${date}. Indoklás: spam`
    )
  })

  it('leaves other items alone', () => {
    const wrapper = mountWith({})

    expect(wrapper.find(NOTICE).exists()).toBe(false)
    expect(wrapper.getComponent({ name: 'OwnerToolbar' }).props('disabled')).toBe(false)
    expect(wrapper.get('.card-stub').classes()).not.toContain('opacity-50')
  })

  it('shows the reason as plain text', () => {
    const notice = mountWith(blocked('<b>x</b> {date} @:a | b\nline 2')).get(NOTICE)

    expect(notice.text()).toContain('<b>x</b> {date} @:a | b\nline 2')
    expect(notice.find('b').exists()).toBe(false)
  })

  it('shows a block made since the list was last open', async () => {
    fetchMyContent.mockImplementation(async () => {
      const store = useUserContentStore()
      store.myContent = [{ ...store.myContent[0], ...blocked('spam') } as any]
      return { success: true, data: { items: store.myContent } }
    })
    const wrapper = mountWith({})
    expect(wrapper.find(NOTICE).exists()).toBe(false)

    await flushPromises()

    expect(wrapper.get(NOTICE).text()).toContain('Reason: spam')
    expect(wrapper.getComponent({ name: 'OwnerToolbar' }).props('disabled')).toBe(true)
  })
})

it('can still load more after a reload replaced a page that was loading', async () => {
  const fullPage = { success: true, data: { items: Array(20).fill({}) } }
  fetchMyContent.mockResolvedValue(fullPage)
  const wrapper = mountWith({})
  await flushPromises()
  const [, loadMore, { canLoadMore }] = useInfiniteScroll.mock.lastCall!

  fetchMyContent.mockResolvedValueOnce({ success: true, data: undefined })
  await Promise.all([loadMore(), (wrapper.vm as any).reload()])

  expect(canLoadMore()).toBe(true)
})
