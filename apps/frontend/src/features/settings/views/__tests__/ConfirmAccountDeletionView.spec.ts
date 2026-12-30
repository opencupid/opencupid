import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockReplace = vi.fn()
const mockPush = vi.fn()
const mockLogout = vi.fn()
const mockDeleteAccount = vi.fn()

vi.mock('vue-router', () => ({
  useRoute: () => ({
    query: { token: 'signed.token' },
    fullPath: '/confirm-account-deletion?token=signed.token',
    meta: { requiresAuth: true },
  }),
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

  it.each([
    [400, { name: 'Login' }],
    [403, { name: 'Login', query: { redirect: '/confirm-account-deletion?token=signed.token' } }],
  ])('on %i says the link is invalid and logs out before opening Login', async (status, target) => {
    mockDeleteAccount.mockResolvedValue({ success: false, message: 'nope', status })
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="deletion-failed"]').text()).toBe(
      'account_deleted.confirm_link_invalid'
    )
    expect(mockLogout).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()

    await wrapper.find('[data-testid="go-to-login"]').trigger('click')
    await flushPromises()

    expect(mockPush).toHaveBeenCalledWith(target)
    expect(mockLogout.mock.invocationCallOrder[0]).toBeLessThan(
      mockPush.mock.invocationCallOrder[0]!
    )
  })

  it('on other failures shows a generic error and stays signed in', async () => {
    mockDeleteAccount.mockResolvedValue({ success: false, message: 'nope', status: 500 })
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="deletion-failed"]').text()).toBe(
      'account_deleted.submit_error'
    )
    expect(wrapper.find('[data-testid="go-to-login"]').exists()).toBe(false)
    expect(mockLogout).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()
  })
})
