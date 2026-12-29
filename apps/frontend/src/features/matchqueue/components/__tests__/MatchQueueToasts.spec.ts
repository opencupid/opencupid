import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'
import type { StoreResponse } from '@/store/helpers'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (k: string, p?: { name: string }) => (p ? `${k} ${p.name}` : k) }),
}))
vi.mock('@/lib/umami', () => ({ tracker: { track: vi.fn() } }))
const icon = vi.hoisted(() => ({ default: { template: '<svg />' } }))
vi.mock('@/assets/icons/arrows/arrow-single-left.svg', () => icon)
vi.mock('@/assets/icons/emojis/smiling-emoji.svg', () => icon)
vi.mock('@/features/auth/stores/authStore', () => ({
  useAuthStore: () => ({ isLoggedIn: false }),
}))
vi.mock('@/features/interaction/components/MatchPopup.vue', () => icon)
vi.mock('../MatchQueueCard.vue', () => ({
  default: {
    emits: ['smile'],
    methods: { focus() {} },
    template: `<button class="smile" @click="$emit('smile')" />`,
  },
}))

import registerToast from '@/lib/toast'
import { useMatchQueueStore } from '../../stores/matchQueueStore'
import MatchQueuePanel from '../MatchQueuePanel.vue'

// The panel with the real toast library.
let wrapper: VueWrapper
let answers: StoreResponse<any>[]

const toasts = () =>
  [...document.querySelectorAll('.Vue-Toastification__toast')].map((el) => ({
    text: el.textContent,
    isError: el.classList.contains('Vue-Toastification__toast--error'),
  }))

async function smile(answer: StoreResponse<any>) {
  answers.push(answer)
  await wrapper.find('.smile').trigger('click')
  await flushPromises()
}

beforeEach(async () => {
  setActivePinia(createPinia())
  localStorage.setItem('match-queue-intro-seen', 'true')
  answers = []
  const store = useMatchQueueStore()
  store.items = ['a', 'b', 'c', 'd'].map(
    (id) => ({ profile: { id, publicName: id }, smiledAtMe: false }) as MatchQueueItem
  )
  vi.spyOn(store, 'load').mockResolvedValue({ success: true, data: undefined })
  vi.spyOn(store, 'markShown').mockResolvedValue()
  vi.spyOn(store, 'smile').mockImplementation(async (item) => {
    store.items = store.items.filter((i) => i.profile.id !== item.profile.id)
    return answers.shift()!
  })
  wrapper = mount(MatchQueuePanel, {
    attachTo: document.body,
    global: { plugins: [{ install: registerToast }] },
  })
  await flushPromises()
})

afterEach(() => {
  wrapper.unmount()
  localStorage.clear()
  vi.restoreAllMocks()
})

it('each toast replaces the one before and gets its full time', async () => {
  const saved = { success: true as const, data: undefined }
  await smile(saved)
  expect(toasts()).toEqual([{ text: 'interactions.you_smiled_at a', isError: false }])
  const timer = document.querySelector<HTMLElement>('.Vue-Toastification__toast > div:last-child')!
  // The library starts the time again when the duration changes.
  let duration = timer.style.animationDuration
  expect(duration).toMatch(/ms$/)

  for (const name of ['b', 'c']) {
    await smile(saved)
    expect(toasts()).toEqual([{ text: `interactions.you_smiled_at ${name}`, isError: false }])
    expect(timer.style.animationDuration).not.toBe(duration)
    duration = timer.style.animationDuration
  }

  await smile({ success: false, message: 'refused', status: 404 })
  expect(toasts()).toEqual([{ text: 'interactions.like_error', isError: true }])
  expect(timer.style.animationDuration).not.toBe(duration)
})
