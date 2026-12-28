import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { VueDatePicker } from '@vuepic/vue-datepicker'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (k: string) => k, locale: { value: 'en' } }),
}))
vi.mock('@/features/userContent/stores/userContentStore', () => ({
  useUserContentStore: () => ({ createEvent: vi.fn(), updateEvent: vi.fn() }),
}))
vi.mock('@/features/app/composables/useAppColorMode', () => ({
  useAppColorMode: () => 'light',
}))
vi.mock('@/features/shared/profileform/LocationSelector.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('@/features/images/components/AttachImageButton.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('@/features/shared/ui/VisibilityToggle.vue', () => ({
  default: { template: '<div />' },
}))

import EditEventDialog from '../EditEventDialog.vue'

enableAutoUnmount(afterEach)

describe('EditEventDialog date picker', () => {
  it('applies the date, keeps the time and closes when a day is clicked', async () => {
    const wrapper = mount(EditEventDialog, {
      attachTo: document.body,
      props: {
        isEdit: true,
        event: {
          id: 'e-1',
          content: 'Community hike',
          isVisible: true,
          startsAt: new Date(2099, 5, 15, 20, 0),
          venue: null,
          location: { country: 'HU', cityName: 'Budapest', lat: null, lon: null },
        } as any,
        defaultLocation: { country: 'HU', cityName: 'Budapest', lat: null, lon: null },
      },
      global: {
        mocks: { $t: (k: string) => k },
        stubs: { BFormGroup: { template: '<div><slot /></div>' } },
      },
    })
    const picker = wrapper.findComponent(VueDatePicker)

    ;(picker.vm as any).openMenu()
    await flushPromises()
    expect(document.querySelector('.dp__menu')).not.toBeNull()

    const day = [...document.querySelectorAll<HTMLElement>('.dp__cell_inner')].find(
      (el) => el.textContent?.trim() === '20'
    )
    day!.click()

    await vi.waitFor(() => expect(document.querySelector('.dp__menu')).toBeNull())
    expect(picker.props('modelValue')).toEqual(new Date(2099, 5, 20, 20, 0))
  })
})
