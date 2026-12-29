import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
vi.mock('vue-toastification', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => ({ update: vi.fn() }),
}))
vi.mock('@/lib/umami', () => ({ tracker: { track: vi.fn() } }))
const icon = vi.hoisted(() => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/arrows/arrow-single-left.svg', () => icon)
vi.mock('@/assets/icons/emojis/smiling-emoji.svg', () => icon)
vi.mock('@/assets/icons/interface/cross.svg', () => icon)
vi.mock('@/features/auth/stores/authStore', () => ({
  useAuthStore: () => ({ isLoggedIn: false }),
}))
vi.mock('@/features/interaction/components/MatchPopup.vue', () => icon)
vi.mock('@/features/publicprofile/components/ProfileContent.vue', () => ({
  default: { props: ['profile'], template: '<p class="profile">{{ profile.publicName }}</p>' },
}))

import { drag, pointer } from '../../__tests__/pointer'
import { useMatchQueueStore } from '../../stores/matchQueueStore'
import MatchQueuePanel from '../MatchQueuePanel.vue'

// The panel with real cards: input meant for one person must not reach the next.
let wrapper: VueWrapper
let sent: string[]

const front = () => wrapper.find('.profile').text()
const click = async (label: string) => {
  await wrapper.find(`button[aria-label="${label}"]`).trigger('click')
}
const press = async (key: string, repeat = false) => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true }))
  await flushPromises()
}

beforeEach(async () => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  localStorage.setItem('match-queue-intro-seen', 'true')
  sent = []
  const store = useMatchQueueStore()
  store.items = ['a', 'b', 'c'].map(
    (id) => ({ profile: { id, publicName: id }, smiledAtMe: false }) as MatchQueueItem
  )
  vi.spyOn(store, 'load').mockResolvedValue({ success: true, data: undefined })
  vi.spyOn(store, 'markShown').mockResolvedValue()
  const answer = (action: string) => async (item: MatchQueueItem) => {
    sent.push(`${action} ${item.profile.id}`)
    store.items = store.items.filter((i) => i.profile.id !== item.profile.id)
    return { success: true as const, data: undefined }
  }
  vi.spyOn(store, 'smile').mockImplementation(answer('smile'))
  vi.spyOn(store, 'pass').mockImplementation(answer('pass'))

  wrapper = mount(MatchQueuePanel, { attachTo: document.body })
  await flushPromises()
  vi.advanceTimersByTime(400)
})

afterEach(() => {
  wrapper.unmount()
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('input right after a smile or pass', () => {
  it.each([
    ['smile', 'interactions.send_a_like'],
    ['pass', 'interactions.pass_button_title'],
  ])('a second click (%s) counts for the next person only after 400 ms', async (action, label) => {
    await click(label)
    await click(label)
    expect(sent).toEqual([`${action} a`])
    expect(front()).toBe('b')

    vi.advanceTimersByTime(400)
    await click(label)
    expect(sent).toEqual([`${action} a`, `${action} b`])
  })

  it('so does a second key press, and a held key never counts', async () => {
    await press('ArrowRight')
    await press('ArrowRight')
    expect(sent).toEqual(['smile a'])

    vi.advanceTimersByTime(400)
    await press('ArrowRight', true)
    expect(sent).toEqual(['smile a'])

    await press('ArrowRight')
    expect(sent).toEqual(['smile a', 'smile b'])
  })

  it('a new drag counts at once', async () => {
    await click('interactions.send_a_like')
    drag(wrapper.find('.card-surface').element, [200, 50], [50, 50])

    expect(sent).toEqual(['smile a', 'pass b'])
  })

  it('a drag begun on the card that left does not carry over', async () => {
    const old = wrapper.find('.card-surface').element
    pointer(old, 'pointerdown', [200, 50])
    pointer(old, 'pointermove', [260, 50])
    await press('ArrowLeft')
    expect(sent).toEqual(['pass a'])

    const next = wrapper.find('.card-surface').element
    expect(next).not.toBe(old)
    for (const el of [old, next]) {
      pointer(el, 'pointermove', [350, 50])
      pointer(el, 'pointerup', [350, 50])
    }
    await flushPromises()

    expect(sent).toEqual(['pass a'])
    expect(wrapper.find('.card-surface').attributes('style')).not.toContain('translateX')
  })
})
