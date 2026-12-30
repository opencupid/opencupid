import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { Tolgee, VueTolgee } from '@tolgee/vue'
import { FormatIcu } from '@tolgee/format-icu'
import en from '@shared/i18n/en.json'
import hu from '@shared/i18n/hu.json'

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

const flaggedAt = new Date('2026-12-30T12:00:00Z')

function mountWith(item: Record<string, unknown>, locale = 'en') {
  const store = useUserContentStore()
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

beforeEach(() => setActivePinia(createPinia()))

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
})
