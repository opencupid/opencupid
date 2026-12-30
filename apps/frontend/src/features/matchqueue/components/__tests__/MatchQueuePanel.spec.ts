import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref, type SetupContext } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'
import type { StoreResponse } from '@/store/helpers'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k),
  }),
}))
const toast = vi.hoisted(() => ({ update: vi.fn() }))
vi.mock('vue-toastification', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => toast,
}))
const track = vi.hoisted(() => vi.fn())
vi.mock('@/lib/umami', () => ({ tracker: { track } }))
const mockApi = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', () => ({
  api: mockApi,
  safeApiCall: async <T>(fn: () => Promise<T>) => fn(),
}))
const authStore = vi.hoisted(() => ({ isLoggedIn: true }))
vi.mock('@/features/auth/stores/authStore', () => ({ useAuthStore: () => authStore }))
vi.mock('@/assets/icons/interface/cards-heart.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('../MatchQueueCard.vue', () => ({
  default: {
    name: 'MatchQueueCard',
    props: ['item'],
    emits: ['smile', 'pass'],
    setup(_props: unknown, { emit, expose }: SetupContext) {
      const root = ref<HTMLElement>()
      expose({
        focus: () => root.value?.focus(),
        answer: (outcome: string) => emit(outcome),
      })
      return { root }
    },
    template: `<div ref="root" class="card-stub" tabindex="-1" :data-name="item.profile.publicName">
      <button class="smile" @click="$emit('smile')" />
      <button class="pass" @click="$emit('pass')" />
    </div>`,
  },
}))
vi.mock('@/features/interaction/components/MatchPopup.vue', () => ({
  default: {
    name: 'MatchPopup',
    props: ['profile', 'match', 'show'],
    emits: ['close', 'messaged'],
    template: '<div v-if="show" class="match-popup">{{ profile.publicName }}</div>',
  },
}))

import { useInteractionStore } from '@/features/interaction/stores/useInteractionStore'
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import type { OwnerProfile } from '@zod/profile/profile.dto'
import MatchQueuePanel from '../MatchQueuePanel.vue'

const INTRO_KEY = 'match-queue-intro-seen'
const person = (name: string) => `cprofile${name}000`

const item = (name: string) =>
  ({
    profile: {
      id: person(name),
      publicName: name,
      languages: ['hu'],
      profileImages: [],
      tags: [],
      location: { country: 'HU' },
      introSocial: '',
      introDating: '',
      isDatingActive: true,
      birthday: '1990-01-01',
      gender: 'female',
      pronouns: null,
      relationship: null,
      hasKids: 'no',
    },
    smiledAtMe: false,
  }) as unknown as MatchQueueItem

/** What each load of the queue answers; an Error makes it fail. */
let queues: (string[] | Error | Promise<string[]>)[]
/** Smiles and passes sent, answered by the test. */
let saves: { name: string; answer: (response: StoreResponse<any>) => Promise<unknown> }[]
let wrapper: VueWrapper
/** Use the real <Transition>, so that a card stays in the page while it leaves. */
let animate: boolean

const shownPosts = () =>
  mockApi.post.mock.calls.map(([url]) => url as string).filter((url) => url.endsWith('/shown'))
const statusCalls = () => mockApi.get.mock.calls.filter(([url]) => url === '/match-queue/status')
const names = (selector: string) =>
  wrapper.findAll(selector).map((card) => card.attributes('data-name'))
/** The cards that can be used, i.e. all but the one waiting behind. */
const cards = () => names('.card-stub:not([inert])')
const front = () => cards()[0]
const waiting = () => names('.card-stub[inert]')
const popups = () => wrapper.findAll('.match-popup').map((p) => p.text())
const press = async (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  document.body.dispatchEvent(event)
  await flushPromises()
}

const saved = (isMatch = false): StoreResponse<any> => ({
  success: true,
  data: { isMatch, from: {}, to: {} },
})
const failed: StoreResponse<any> = { success: false, message: 'failed' }

/** The toasts shown, as type and text. */
const toasts = () =>
  toast.update.mock.calls.map(([, { content, options }]) => [options.type, content])

async function open(...loads: typeof queues) {
  queues = loads
  wrapper = mount(MatchQueuePanel, {
    attachTo: document.body,
    global: { stubs: { transition: !animate } },
  })
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  useOwnerProfileStore().profile = { id: 'me', isDatingActive: true } as OwnerProfile
  localStorage.setItem(INTRO_KEY, 'true')
  authStore.isLoggedIn = true
  saves = []
  animate = false
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})

  mockApi.get.mockImplementation(async (url: string) => {
    if (url === '/match-queue/status') return { data: { success: true, hasNew: false } }
    const names = await queues.shift()
    if (!names || names instanceof Error) throw names ?? new Error('unexpected load')
    return { data: { success: true, items: names.map(item) } }
  })
  mockApi.post.mockResolvedValue({ data: { success: true } })

  const interactions = useInteractionStore()
  const send = (id: string) =>
    new Promise<StoreResponse<any>>((resolve) => {
      saves.push({
        name: id,
        answer: (response) => {
          resolve(response)
          return flushPromises()
        },
      })
    })
  vi.spyOn(interactions, 'sendLike').mockImplementation(send)
  vi.spyOn(interactions, 'passProfile').mockImplementation(send)
})

afterEach(() => {
  wrapper.unmount()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('showing people', () => {
  it('shows one card at a time and marks each as shown once', async () => {
    await open(['a', 'b'])
    expect(cards()).toEqual(['a'])
    expect(shownPosts()).toEqual([`/match-queue/${person('a')}/shown`])

    await wrapper.find('.pass').trigger('click')
    expect(front()).toBe('b')
    await saves[0]!.answer(failed) // a comes back

    expect(front()).toBe('a')
    expect(shownPosts()).toEqual([
      `/match-queue/${person('a')}/shown`,
      `/match-queue/${person('b')}/shown`,
    ])
  })

  it('has the next person waiting behind the card, only to look at', async () => {
    await open(['a', 'b', 'c'])
    expect(waiting()).toEqual(['b'])
    expect(wrapper.find('[inert]').attributes('aria-hidden')).toBe('true')

    wrapper.findAllComponents({ name: 'MatchQueueCard' })[1]!.vm.$emit('smile')
    await flushPromises()
    expect(saves).toHaveLength(0)

    await press('ArrowLeft')
    expect([front(), waiting()]).toEqual(['b', ['c']])
    await press('ArrowLeft')
    expect([front(), waiting()]).toEqual(['c', []])
  })

  it('marks someone as shown again whom a reload brings back after a pass', async () => {
    await open(['a'], ['a'])
    await wrapper.find('.pass').trigger('click')
    await saves[0]!.answer({ success: true, data: undefined })

    expect(front()).toBe('a')
    expect(shownPosts()).toHaveLength(2)
  })

  it('closes with the close button', async () => {
    await open(['a'])
    await wrapper.find('header button').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('checks for someone new when it closes, after the shown marks are saved', async () => {
    let finish = () => {}
    mockApi.post.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    await open(['a'])
    wrapper.unmount()
    await flushPromises()
    expect(statusCalls()).toHaveLength(0)

    finish()
    await flushPromises()

    expect(statusCalls()).toHaveLength(1)
  })

  it('sends nothing when a logout closes it', async () => {
    await open(['a'])
    authStore.isLoggedIn = false
    wrapper.unmount()
    await flushPromises()

    expect(statusCalls()).toHaveLength(0)
  })
})

describe('intro', () => {
  it('lies over the queue, once per device', async () => {
    localStorage.clear()
    await open(['a'])
    expect(wrapper.text()).toContain('match_queue.intro_title')
    // The cards are there to see, but not to use.
    expect(wrapper.find('.card-stub').element.closest('[inert]')).not.toBeNull()
    expect(wrapper.find('.match-queue-intro').element.closest('[inert]')).toBeNull()
    expect(shownPosts()).toEqual([])

    await press('ArrowRight')
    expect(saves).toHaveLength(0)

    await wrapper.find('.match-queue-intro button').trigger('click')
    expect(wrapper.find('[data-name="a"]').element.closest('[inert]')).toBeNull()
    expect(document.activeElement).toBe(wrapper.find('[data-name="a"]').element)
    expect(shownPosts()).toHaveLength(1)
    expect(localStorage.getItem(INTRO_KEY)).toBe('true')

    wrapper.unmount()
    await open(['a'])
    expect(wrapper.find('.match-queue-intro').exists()).toBe(false)
  })
})

describe('smile and pass', () => {
  it.each([
    ['ArrowRight', '.smile', 'sendLike', 'interaction-create-like'],
    ['ArrowLeft', '.pass', 'passProfile', 'interaction-pass'],
  ] as const)('%s does the same as the %s button', async (key, button, action, event) => {
    await open(['a', 'b', 'c'])
    await press(key)
    await wrapper.find(button).trigger('click')

    expect(front()).toBe('c')
    const calls = vi.mocked(useInteractionStore()[action]).mock.calls
    expect(calls.map(([id]) => id)).toEqual([person('a'), person('b')])
    expect(track.mock.calls.map(([name]) => name)).toEqual([event, event])
    expect(track.mock.calls[0]![1]).toMatchObject({ source: 'queue' })
  })

  it('sends smiles anonymously', async () => {
    await open(['a'])
    await press('ArrowRight')

    expect(useInteractionStore().sendLike).toHaveBeenCalledWith(person('a'), true)
    expect(track).toHaveBeenCalledWith('interaction-create-like', {
      anonymous: true,
      source: 'queue',
    })
  })

  it.each([
    { repeat: true },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
  ])('leaves an arrow key with %o alone', async (init) => {
    await open(['a'])
    await press('ArrowLeft', init)

    expect(saves).toHaveLength(0)
  })

  it('ignores input on a card that is flying off', async () => {
    animate = true
    await open(['a', 'b'])
    const leaving = wrapper.find('[data-name="a"]')
    await leaving.find('.smile').trigger('click')
    expect(document.contains(leaving.element)).toBe(true)
    expect(leaving.classes()).toContain('card-smile-leave-active')
    ;(leaving.element.querySelector('.pass') as HTMLElement).click()
    await flushPromises()

    expect(saves.map((s) => s.name)).toEqual([person('a')])
  })

  it('makes way without flying off for someone whose smile failed', async () => {
    animate = true
    await open(['a', 'b'])
    await press('ArrowRight')
    await saves[0]!.answer(failed)

    expect(cards()).toEqual(['a'])
  })

  it('does not fly off with reduced motion', async () => {
    animate = true
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: media.includes('reduce'),
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    await open(['a', 'b'])
    await press('ArrowRight')
    vi.unstubAllGlobals()

    expect(cards()).toEqual(['b'])
  })

  it('takes only the first of two answers in the same moment', async () => {
    await open(['a', 'b'])
    const card = wrapper.findComponent({ name: 'MatchQueueCard' })
    card.vm.$emit('smile')
    card.vm.$emit('pass')
    await flushPromises()

    expect(saves.map((s) => s.name)).toEqual([person('a')])
    expect(front()).toBe('b')
  })

  it('says nothing about a smile', async () => {
    await open(['a', 'b'])
    await press('ArrowRight')
    await saves[0]!.answer(saved())

    expect(toasts()).toEqual([])
    expect(popups()).toEqual([])
  })

  it('says nothing about a pass', async () => {
    await open(['a', 'b'])
    await press('ArrowLeft')
    await saves[0]!.answer({ success: true, data: undefined })

    expect(toasts()).toEqual([])
  })

  it.each(['ArrowLeft', 'ArrowRight'])('reports a failed save (%s)', async (key) => {
    await open(['a', 'b'])
    await press(key)
    await saves[0]!.answer(failed)

    expect(toasts()).toEqual([['error', 'interactions.like_error']])
    expect(front()).toBe('a')
  })

  it.each(['ArrowLeft', 'ArrowRight'])(
    'reports a refused save and moves on to the next person (%s)',
    async (key) => {
      await open(['a', 'b'])
      await press(key)
      await saves[0]!.answer({ ...failed, status: 404 })

      expect(toasts()).toEqual([['error', 'interactions.like_error']])
      expect(front()).toBe('b')
    }
  )

  it('keeps the keyboard focus on the card in front', async () => {
    await open(['a', 'b'])
    const button = wrapper.find('.smile').element as HTMLElement
    button.focus()
    button.click()
    await flushPromises()

    expect(document.activeElement).toBe(wrapper.find('[data-name="b"]').element)
  })
})

describe('match', () => {
  it('opens the pop-up without a toast, and arrow keys wait for it to close', async () => {
    await open(['a', 'b', 'c'])
    await press('ArrowRight')
    await saves[0]!.answer(saved(true))
    expect(popups()).toEqual(['a'])
    expect(toasts()).toEqual([])

    await press('ArrowRight')
    expect(front()).toBe('b')

    wrapper.findComponent({ name: 'MatchPopup' }).vm.$emit('close')
    await flushPromises()
    expect(popups()).toEqual([])
    await press('ArrowRight')
    expect(front()).toBe('c')
  })

  it('makes everything behind the pop-up inert until it closes', async () => {
    await open(['a', 'b'])
    const isInert = (selector: string) => wrapper.find(selector).element.closest('[inert]') !== null
    expect(isInert('.smile')).toBe(false)

    await press('ArrowRight')
    await saves[0]!.answer(saved(true))
    expect(isInert('.smile')).toBe(true)
    expect(isInert('header button')).toBe(true)
    expect(isInert('.match-popup')).toBe(false)

    wrapper.findComponent({ name: 'MatchPopup' }).vm.$emit('close')
    await flushPromises()
    expect(isInert('.smile')).toBe(false)
    expect(isInert('header button')).toBe(false)
  })

  it('opens for the last card and stays while the queue reloads', async () => {
    let finishLoad: (names: string[]) => void = () => {}
    await open(['a'], new Promise<string[]>((resolve) => (finishLoad = resolve)))
    await press('ArrowRight')
    await saves[0]!.answer(saved(true))
    expect(popups()).toEqual(['a'])

    finishLoad(['b'])
    await flushPromises()

    expect(popups()).toEqual(['a'])
    expect(front()).toBe('b')
    expect(document.activeElement).toBe(document.body) // not taken from the pop-up
  })

  it('shows two matches one after the other', async () => {
    await open(['a', 'b', 'c'])
    await press('ArrowRight')
    await press('ArrowRight')
    await saves[0]!.answer(saved(true))
    await saves[1]!.answer(saved(true))
    expect(popups()).toEqual(['a'])

    wrapper.findAllComponents({ name: 'MatchPopup' })[0]!.vm.$emit('close')
    await flushPromises()

    expect(popups()).toEqual(['b'])
  })
})

describe('no card', () => {
  const state = () => ({
    loading: wrapper.find('[role="status"]').exists(),
    empty: wrapper.text().includes('match_queue.empty_title'),
    error: wrapper.find('[role="alert"]').exists(),
  })

  it('says all caught up only when the queue is', async () => {
    let finishLoad: (names: string[]) => void = () => {}
    await open(new Promise<string[]>((resolve) => (finishLoad = resolve)))
    expect(state()).toEqual({ loading: true, empty: false, error: false })

    finishLoad([])
    await flushPromises()
    expect(state()).toEqual({ loading: false, empty: true, error: false })
    expect(wrapper.text()).toContain('match_queue.empty_text')

    await wrapper.find('.state button').trigger('click')
    expect(wrapper.emitted('browse-map')).toHaveLength(1)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('waits for the last save before saying so', async () => {
    await open(['a'], [])
    await press('ArrowLeft')
    expect(state()).toEqual({ loading: true, empty: false, error: false })

    await saves[0]!.answer({ success: true, data: undefined })
    expect(state()).toEqual({ loading: false, empty: true, error: false })
  })

  it('offers a retry after a failed load', async () => {
    await open(new Error('failed'), ['a'])
    expect(state()).toEqual({ loading: false, empty: false, error: true })

    const retry = wrapper.find('[role="alert"] button')
    expect(wrapper.find('[role="alert"] h2').text()).toBe('uicomponents.error.title')
    expect(retry.text()).toBe('match_queue.retry_button')
    await retry.trigger('click')
    await flushPromises()

    expect(front()).toBe('a')
    expect(state()).toEqual({ loading: false, empty: false, error: false })
  })
})
