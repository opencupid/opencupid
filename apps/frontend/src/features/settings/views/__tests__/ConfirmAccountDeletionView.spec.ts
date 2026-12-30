import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockReplace = vi.fn()
const mockPush = vi.fn()
const mockLogout = vi.fn()
const mockDeleteAccount = vi.fn()

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: { token: 'signed.token' } }),
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
}))
vi.mock('@/features/auth/stores/authStore', () => ({
  useAuthStore: () => ({ logout: mockLogout }),
}))
vi.mock('@/store/userStore', () => ({
  useUserStore: () => ({ deleteAccount: mockDeleteAccount }),
}))

import ConfirmAccountDeletionView from '../ConfirmAccountDeletionView.vue'

async function mountView() {
  const wrapper = mount(ConfirmAccountDeletionView, {
    global: {
      mocks: { $t: (k: string) => k },
      stubs: {
        AuthLayout: { template: '<div><slot /></div>' },
        BSpinner: true,
        BButton: { template: '<button><slot /></button>' },
      },
    },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('ConfirmAccountDeletionView', () => {
  it('deletes the account, logs out, then opens the exit survey', async () => {
    mockDeleteAccount.mockResolvedValue({ success: true })
    await mountView()

    expect(mockDeleteAccount).toHaveBeenCalledWith('signed.token')
    expect(mockReplace).toHaveBeenCalledWith({ name: 'AccountDeleted' })
    expect(mockLogout.mock.invocationCallOrder[0]).toBeLessThan(
      mockReplace.mock.invocationCallOrder[0]!
    )
  })

  it('says the link is invalid and stays signed in when the deletion is refused', async () => {
    mockDeleteAccount.mockResolvedValue({ success: false, message: 'nope' })
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="deletion-failed"]').exists()).toBe(true)
    expect(mockLogout).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('logs out before opening Login from the failed state', async () => {
    mockDeleteAccount.mockResolvedValue({ success: false, message: 'nope' })
    const wrapper = await mountView()

    await wrapper.find('[data-testid="go-to-login"]').trigger('click')
    await flushPromises()

    expect(mockPush).toHaveBeenCalledWith({ name: 'Login' })
    expect(mockLogout.mock.invocationCallOrder[0]).toBeLessThan(
      mockPush.mock.invocationCallOrder[0]!
    )
  })
})
