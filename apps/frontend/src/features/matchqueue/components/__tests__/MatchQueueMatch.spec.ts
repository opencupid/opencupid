import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { SetupContext } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { InteractionEdgePair } from '@zod/interaction/interaction.dto'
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
vi.mock('@/features/auth/stores/authStore', () => ({
  useAuthStore: () => ({ isLoggedIn: false }),
}))
vi.mock('@/features/interaction/components/MatchPair.vue', () => icon)
vi.mock('@/features/messaging/components/ContactFormPanel.vue', () => icon)
vi.mock('../MatchQueueCard.vue', () => ({
  default: {
    name: 'MatchQueueCard',
    props: ['item'],
    emits: ['smile', 'pass'],
    setup: (_props: unknown, { expose }: SetupContext) => expose({ focus: () => {} }),
    template: '<button class="smile" @click="$emit(\'smile\')" />',
  },
}))

import { useMatchQueueStore } from '../../stores/matchQueueStore'
import MatchQueuePanel from '../MatchQueuePanel.vue'

// The panel with the real match pop-up in its real modal.
let wrapper: VueWrapper
const modal = () => wrapper.findComponent({ name: 'BModal' })
const isInert = () =>
  ['header', '.stage-area'].map((s) => wrapper.find(s).attributes('inert') !== undefined)

beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.setItem('match-queue-intro-seen', 'true')
  const store = useMatchQueueStore()
  const pair = { isMatch: true, from: { profile: {} }, to: { profile: {} } }
  store.items = ['a', 'b'].map(
    (id) => ({ profile: { id, publicName: id }, smiledAtMe: false }) as MatchQueueItem
  )
  vi.spyOn(store, 'load').mockResolvedValue({ success: true, data: undefined })
  vi.spyOn(store, 'markShown').mockResolvedValue()
  vi.spyOn(store, 'smile').mockImplementation(async () => {
    store.items = store.items.slice(1)
    return { success: true, data: pair as unknown as InteractionEdgePair }
  })
  wrapper = mount(MatchQueuePanel, {
    attachTo: document.body,
    global: { stubs: { transition: false }, mocks: { $t: (k: string) => k } },
  })
})

afterEach(() => {
  wrapper.unmount()
  localStorage.clear()
  vi.restoreAllMocks()
})

it('Escape does not hide the match pop-up, and closing it frees the queue', async () => {
  await wrapper.find('.smile').trigger('click')
  await vi.waitFor(() => expect(modal().emitted('shown')).toBeDefined())
  expect(isInert()).toEqual([true, true])
  const button = document.querySelector<HTMLElement>('.modal button')!

  button.focus()
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(modal().emitted('hide')).toBeUndefined() // emitted at once if it hides

  button.click()
  await flushPromises()
  expect(isInert()).toEqual([false, false])
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLElement>('.modal')!.style.display).toBe('none')
  )
})
