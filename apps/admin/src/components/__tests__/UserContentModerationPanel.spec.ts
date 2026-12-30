import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../composables/useContentModeration', () => ({
  listContent: vi.fn(),
  blockContent: vi.fn(),
  unblockContent: vi.fn(),
}))

import * as contentApi from '../../composables/useContentModeration'
import UserContentModerationPanel from '../UserContentModerationPanel.vue'

const api = vi.mocked(contentApi)

const activeItem = {
  id: 'c1',
  kind: 'event' as const,
  content: 'Herb walk',
  createdAt: new Date('2026-12-01T10:00:00Z'),
  isVisible: true,
  postedBy: { id: 'p1', publicName: 'Alice' },
  images: [
    {
      mimeType: 'image/jpeg',
      altText: '',
      position: 0,
      blurhash: null,
      variants: [{ size: 'card', url: '/media/a-card.webp' }],
    },
  ],
  event: null,
  community: null,
  moderation: null,
}
const blockedItem = {
  ...activeItem,
  id: 'c2',
  kind: 'post' as const,
  content: 'Buy pills',
  isVisible: false,
  postedBy: { id: 'p2', publicName: 'Bob' },
  images: [],
  moderation: { reason: 'spam link', flaggedAt: new Date('2026-12-30T10:00:00Z') },
}

const listing = (items: unknown[], nextCursor: string | null = null) =>
  ({ success: true, items, total: items.length, nextCursor }) as any

const button = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('button').find((b) => b.text() === text)!

async function mountPanel() {
  const wrapper = mount(UserContentModerationPanel)
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listContent.mockResolvedValue(listing([activeItem, blockedItem]))
  api.blockContent.mockResolvedValue({ success: true })
  api.unblockContent.mockResolvedValue({ success: true })
})

describe('listing', () => {
  it('loads the first page of everything', async () => {
    await mountPanel()
    expect(api.listContent).toHaveBeenCalledWith({
      kind: undefined,
      status: 'all',
      cursor: undefined,
      pageSize: 24,
    })
  })

  it('shows an active item with its image, author and a Block button', async () => {
    const card = (await mountPanel()).findAll('[data-testid="content-item"]')[0]!

    expect(card.text()).toContain('Herb walk')
    expect(card.text()).toContain('Alice')
    expect(card.text()).toContain('event')
    expect(card.text()).not.toContain('Hidden by author')
    expect(card.get('img').attributes('src')).toBe('/media/a-card.webp')
    expect(card.findAll('button').map((b) => b.text())).toEqual(['Block'])
  })

  it('shows a blocked item with its date, reason and an Unblock button', async () => {
    const card = (await mountPanel()).findAll('[data-testid="content-item"]')[1]!

    expect(card.text()).toContain('Hidden by author')
    expect(card.text()).toContain(new Date('2026-12-30T10:00:00Z').toLocaleDateString())
    expect(card.text()).toContain('spam link')
    expect(card.find('img').exists()).toBe(false)
    expect(card.findAll('button').map((b) => b.text())).toEqual(['Unblock'])
  })

  it('shows an empty state', async () => {
    api.listContent.mockResolvedValue(listing([]))
    expect((await mountPanel()).text()).toContain('No content')
  })

  it('shows a load error', async () => {
    api.listContent.mockRejectedValue(new Error('500: boom'))
    expect((await mountPanel()).text()).toContain('500: boom')
  })
})

describe('community and event text', () => {
  const community = {
    description: 'Hidden abuse\nline 2',
    contactUrl: 'https://scam.example',
    contactEmail: 'scam@example.org',
  }

  it('shows a community description and contacts on the card and in the dialog', async () => {
    api.listContent.mockResolvedValue(listing([{ ...activeItem, kind: 'community', community }]))
    const wrapper = await mountPanel()
    await button(wrapper, 'Block').trigger('click')

    for (const place of ['[data-testid="content-item"]', '[data-testid="dialog-content"]']) {
      for (const text of Object.values(community)) {
        expect(wrapper.get(place).text()).toContain(text)
      }
    }
    // A reported address may be harmful, so it must not be one click away.
    expect(wrapper.find('a[href*="scam"]').exists()).toBe(false)
  })

  it("shows an event's venue", async () => {
    api.listContent.mockResolvedValue(listing([{ ...activeItem, event: { venue: 'Old mill' } }]))
    const wrapper = await mountPanel()
    await button(wrapper, 'Block').trigger('click')

    expect(wrapper.get('[data-testid="content-item"]').text()).toContain('Old mill')
    expect(wrapper.get('[data-testid="dialog-content"]').text()).toContain('Old mill')
  })
})

describe('infinite scroll', () => {
  // Like a browser: observing an element reports its current visibility.
  let sentinelVisible: boolean
  beforeEach(() => {
    sentinelVisible = true
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private callback: (entries: unknown[]) => void) {}
        observe() {
          queueMicrotask(() => this.callback([{ isIntersecting: sentinelVisible }]))
        }
        unobserve() {}
        disconnect() {}
      }
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps loading while the end of the list stays in view', async () => {
    api.listContent
      .mockResolvedValueOnce(listing([activeItem], 'c1'))
      .mockResolvedValueOnce(listing([blockedItem], 'c2'))
      .mockResolvedValueOnce(listing([{ ...activeItem, id: 'c3' }]))

    const wrapper = await mountPanel()

    expect(api.listContent.mock.calls.map(([query]) => query.cursor)).toEqual([
      undefined,
      'c1',
      'c2',
    ])
    expect(wrapper.findAll('[data-testid="content-item"]')).toHaveLength(3)
  })

  it('waits for scrolling when the end of the list is out of view', async () => {
    sentinelVisible = false
    api.listContent.mockResolvedValue(listing([activeItem], 'c1'))
    await mountPanel()
    expect(api.listContent).toHaveBeenCalledOnce()
  })

  it('stops at a failed page, keeps the list, and retries that page on request', async () => {
    api.listContent
      .mockResolvedValueOnce(listing([activeItem], 'c1'))
      .mockRejectedValueOnce(new Error('500: boom'))
    const wrapper = await mountPanel()

    expect(api.listContent).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('500: boom')
    expect(wrapper.text()).toContain('Herb walk')

    api.listContent.mockResolvedValueOnce(listing([blockedItem]))
    await button(wrapper, 'Retry').trigger('click')
    await flushPromises()

    expect(api.listContent).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'c1' }))
    expect(wrapper.text()).not.toContain('500: boom')
    expect(wrapper.findAll('[data-testid="content-item"]')).toHaveLength(2)
  })
})

describe('filters', () => {
  it('refetches from the top when kind or status changes', async () => {
    const wrapper = await mountPanel()

    await wrapper.get('#content-kind').setValue('event')
    await wrapper.get('#content-status').setValue('blocked')
    await flushPromises()

    expect(api.listContent).toHaveBeenLastCalledWith({
      kind: 'event',
      status: 'blocked',
      cursor: undefined,
      pageSize: 24,
    })
  })

  it('clears the old list when the new filter fails to load', async () => {
    const wrapper = await mountPanel()
    api.listContent.mockRejectedValueOnce(new Error('500: boom'))

    await wrapper.get('#content-status').setValue('blocked')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="content-item"]')).toHaveLength(0)
    expect(wrapper.text()).toContain('0 items')

    await button(wrapper, 'Retry').trigger('click')
    await flushPromises()
    expect(api.listContent).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'blocked', cursor: undefined })
    )
    expect(wrapper.text()).toContain('Buy pills')
  })

  it('ignores a slower response to an earlier filter', async () => {
    const wrapper = await mountPanel()
    let resolveSlow!: (value: unknown) => void
    api.listContent
      .mockReturnValueOnce(new Promise((resolve) => (resolveSlow = resolve)) as any)
      .mockResolvedValueOnce(listing([blockedItem]))

    await wrapper.get('#content-kind').setValue('event')
    await wrapper.get('#content-status').setValue('blocked')
    await flushPromises()
    resolveSlow(listing([activeItem]))
    await flushPromises()

    expect(wrapper.text()).toContain('Buy pills')
    expect(wrapper.text()).not.toContain('Herb walk')
  })
})

describe('blocking', () => {
  async function openDialog() {
    const wrapper = await mountPanel()
    await button(wrapper, 'Block').trigger('click')
    return wrapper
  }

  it('warns that the author sees the reason and requires one', async () => {
    const wrapper = await openDialog()
    const confirm = button(wrapper, 'Block content')

    expect(wrapper.text()).toContain('The author will see this reason exactly as written.')
    expect(confirm.attributes('disabled')).toBeDefined()

    await wrapper.get('textarea').setValue('   ')
    expect(confirm.attributes('disabled')).toBeDefined()

    await wrapper.get('textarea').setValue('spam')
    expect(confirm.attributes('disabled')).toBeUndefined()
  })

  it('shows the whole text in the dialog, not the clamped preview', async () => {
    const wrapper = await openDialog()
    const text = wrapper.get('.modal [data-testid="dialog-content"]')

    expect(text.text()).toBe('Herb walk')
    expect(text.classes()).not.toContain('content-text')
  })

  it('sends the trimmed reason, closes and reloads from the top', async () => {
    const wrapper = await openDialog()
    await wrapper.get('textarea').setValue('  spam ')
    await button(wrapper, 'Block content').trigger('click')
    await flushPromises()

    expect(api.blockContent).toHaveBeenCalledWith('c1', 'spam')
    expect(wrapper.find('.modal').exists()).toBe(false)
    expect(api.listContent).toHaveBeenCalledTimes(2)
    expect(api.listContent).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: undefined }))
  })

  it('cannot be confirmed twice while saving', async () => {
    api.blockContent.mockReturnValue(new Promise(() => {}))
    const wrapper = await openDialog()
    await wrapper.get('textarea').setValue('spam')
    await button(wrapper, 'Block content').trigger('click')

    expect(button(wrapper, 'Saving...').attributes('disabled')).toBeDefined()
  })

  it('keeps the dialog and the typed reason when it fails', async () => {
    api.blockContent.mockRejectedValue(new Error('409: Content is already blocked'))
    const wrapper = await openDialog()
    await wrapper.get('textarea').setValue('spam')
    await button(wrapper, 'Block content').trigger('click')
    await flushPromises()

    expect(wrapper.get('.modal').text()).toContain('409: Content is already blocked')
    expect(wrapper.get('textarea').element.value).toBe('spam')
  })

  it('starts empty the next time it is opened', async () => {
    const wrapper = await openDialog()
    await wrapper.get('textarea').setValue('spam')
    await button(wrapper, 'Cancel').trigger('click')
    await button(wrapper, 'Block').trigger('click')

    expect(wrapper.get('textarea').element.value).toBe('')
  })
})

describe('unblocking', () => {
  it('asks first, then unblocks and reloads', async () => {
    const wrapper = await mountPanel()
    await button(wrapper, 'Unblock').trigger('click')

    expect(api.unblockContent).not.toHaveBeenCalled()
    expect(wrapper.find('textarea').exists()).toBe(false)

    await button(wrapper, 'Unblock content').trigger('click')
    await flushPromises()

    expect(api.unblockContent).toHaveBeenCalledWith('c2')
    expect(api.listContent).toHaveBeenCalledTimes(2)
  })
})
