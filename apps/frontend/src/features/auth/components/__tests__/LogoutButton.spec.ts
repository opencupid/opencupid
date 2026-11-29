import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockPush = vi.fn()
const mockLogout = vi.fn()

vi.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
vi.mock('@/features/auth/stores/authStore', () => ({
  useAuthStore: () => ({ logout: mockLogout }),
}))
vi.mock('@/assets/icons/interface/logout.svg', () => ({ default: { template: '<svg />' } }))

import LogoutButton from '../LogoutButton.vue'

function mountButton() {
  return mount(LogoutButton, {
    global: { stubs: { BButton: { template: '<button><slot /></button>' } } },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('LogoutButton', () => {
  it('goes to Login only once logout has finished', async () => {
    let finishLogout!: () => void
    mockLogout.mockReturnValueOnce(new Promise<void>((resolve) => (finishLogout = resolve)))
    const wrapper = mountButton()

    await wrapper.find('button').trigger('click')
    expect(mockLogout).toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()

    finishLogout()
    await flushPromises()
    expect(mockPush).toHaveBeenCalledWith({ name: 'Login' })
  })
})
