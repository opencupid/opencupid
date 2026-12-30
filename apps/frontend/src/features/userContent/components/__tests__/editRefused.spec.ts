import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const update = vi.fn()

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (k: string) => k, locale: { value: 'en' } }),
}))
vi.mock('@/features/userContent/stores/userContentStore', () => ({
  useUserContentStore: () => ({
    updatePost: update,
    updateEvent: update,
    updateCommunity: update,
  }),
}))
vi.mock('@/features/app/composables/useAppColorMode', () => ({ useAppColorMode: () => 'light' }))
vi.mock('@vuepic/vue-datepicker', () => ({ VueDatePicker: { template: '<div />' } }))
vi.mock('@/features/shared/profileform/LocationSelector.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('@/features/images/components/AttachImageButton.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('@/features/shared/ui/VisibilityToggle.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/features/shared/ui/PostIt.vue', () => ({ default: { template: '<div />' } }))

import EditPostDialog from '@/features/posts/components/EditPostDialog.vue'
import EditEventDialog from '@/features/events/components/EditEventDialog.vue'
import EditCommunityDialog from '@/features/community/components/EditCommunityDialog.vue'

const location = { country: 'HU', cityName: 'Budapest', lat: null, lon: null }
const item = { id: 'c1', content: 'A long enough text', isVisible: true, location }

const dialogs: [string, any, Record<string, unknown>][] = [
  ['post', EditPostDialog, { post: { ...item, type: 'OFFER' } }],
  ['event', EditEventDialog, { event: { ...item, startsAt: new Date(2099, 5, 15), venue: null } }],
  ['community', EditCommunityDialog, { community: item }],
]

async function save(dialog: any, props: Record<string, unknown>) {
  const wrapper = mount(dialog, {
    props: { isEdit: true, defaultLocation: location, ...props },
    global: {
      mocks: { $t: (k: string) => k },
      stubs: {
        BForm: { emits: ['submit'], template: '<form @submit="$emit(\'submit\', $event)" />' },
      },
    },
  })
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(update).toHaveBeenCalledOnce()
  return wrapper
}

beforeEach(() => update.mockReset())

describe.each(dialogs)('saving a %s', (_kind, dialog, props) => {
  it('closes when the item can no longer be edited, so the author sees why in the list', async () => {
    update.mockResolvedValue({ success: false, message: 'not found', status: 404 })
    expect((await save(dialog, props)).emitted('cancel')).toHaveLength(1)
  })

  it('stays open on any other failure, keeping what was typed', async () => {
    update.mockResolvedValue({ success: false, message: 'error', status: 500 })
    expect((await save(dialog, props)).emitted('cancel')).toBeUndefined()
  })
})
