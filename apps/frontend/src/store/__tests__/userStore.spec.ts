import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useUserStore } from '../userStore'

const { mockApi, mockSafeApiCall, mockBus } = vi.hoisted(() => {
  return {
    mockApi: {
      get: vi.fn(),
      patch: vi.fn(),
      post: vi.fn(),
      delete: vi.fn(),
      defaults: { headers: { common: {} as Record<string, string> } },
    },
    mockSafeApiCall: vi.fn((fn: () => Promise<unknown>) => fn()),
    mockBus: { emit: vi.fn(), on: vi.fn() },
  }
})

vi.mock('@/lib/api', () => ({
  api: mockApi,
  safeApiCall: mockSafeApiCall,
}))

vi.mock('@/lib/bus', () => ({
  bus: mockBus,
}))

const mockAuthState = { isLoggedIn: false }
vi.mock('@/features/auth/stores/authStore', () => ({
  useAuthStore: vi.fn(() => mockAuthState),
}))

vi.stubGlobal('__APP_CONFIG__', {
  API_BASE_URL: 'http://localhost:3000',
  NODE_ENV: 'production',
})
afterAll(() => vi.unstubAllGlobals())

const validUser = {
  email: 'test@example.com',
  phonenumber: '',
  language: 'en',
  isPushNotificationEnabled: false,
}

describe('userStore', () => {
  // Bus handlers are registered at module load time, capture before clearAllMocks
  const busHandlers = new Map<string, (payload: Record<string, unknown>) => Promise<void>>()
  function captureBusHandlers() {
    for (const [event, handler] of mockBus.on.mock.calls) {
      busHandlers.set(
        event as string,
        handler as (payload: Record<string, unknown>) => Promise<void>
      )
    }
  }
  captureBusHandlers()

  describe('account deletion', () => {
    it('requests the confirmation email', async () => {
      mockApi.post.mockResolvedValue({ data: { success: true } })
      const result = await useUserStore().requestAccountDeletion()
      expect(mockApi.post).toHaveBeenCalledWith('/users/me/deletion-request')
      expect(result.success).toBe(true)
    })

    it('deletes the account with the emailed token', async () => {
      mockApi.delete.mockResolvedValue({ data: { success: true } })
      const result = await useUserStore().deleteAccount('signed.token')
      expect(mockApi.delete).toHaveBeenCalledWith('/users/me', { data: { token: 'signed.token' } })
      expect(result.success).toBe(true)
    })
  })

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    mockAuthState.isLoggedIn = false
    mockSafeApiCall.mockImplementation((fn: () => Promise<unknown>) => fn())
  })

  describe('fetchUser', () => {
    it('calls GET /users/me and stores parsed result', async () => {
      mockApi.get.mockResolvedValue({ data: { user: validUser } })

      const store = useUserStore()
      const result = await store.fetchUser()

      expect(mockApi.get).toHaveBeenCalledWith('/users/me')
      expect(result.success).toBe(true)
      expect(result.success && result.data).toEqual(validUser)
      expect(store.user).toEqual(validUser)
    })

    it('returns error on invalid user data', async () => {
      mockApi.get.mockResolvedValue({ data: { user: { invalid: true } } })

      const store = useUserStore()
      const result = await store.fetchUser()

      expect(result.success).toBe(false)
      expect(store.user).toBeNull()
    })

    it('returns error on API failure', async () => {
      mockSafeApiCall.mockRejectedValue(new Error('Network error'))

      const store = useUserStore()
      const result = await store.fetchUser()

      expect(result.success).toBe(false)
      expect(store.user).toBeNull()
    })

    it('sets isLoading during fetch', async () => {
      let resolveApi: (value: unknown) => void
      mockApi.get.mockReturnValue(
        new Promise((resolve) => {
          resolveApi = resolve
        })
      )

      const store = useUserStore()
      const fetchPromise = store.fetchUser()

      expect(store.isLoading).toBe(true)

      resolveApi!({ data: { user: validUser } })
      await fetchPromise

      expect(store.isLoading).toBe(false)
    })
  })

  describe('updateLanguage', () => {
    it('calls PATCH /users/me with language', async () => {
      mockApi.patch.mockResolvedValue({ data: { success: true } })

      const store = useUserStore()
      store.user = { ...validUser }
      const result = await store.updateLanguage('de')

      expect(mockApi.patch).toHaveBeenCalledWith('/users/me', { language: 'de' })
      expect(result.success).toBe(true)
      expect(store.user!.language).toBe('de')
    })

    it('returns error on failure', async () => {
      mockSafeApiCall.mockRejectedValue(new Error('Failed'))

      const store = useUserStore()
      const result = await store.updateLanguage('de')

      expect(result.success).toBe(false)
    })
  })

  describe('language:changed bus listener', () => {
    it('skips PATCH when user data has not been loaded yet', async () => {
      mockAuthState.isLoggedIn = true
      const handler = busHandlers.get('language:changed')!

      const store = useUserStore()
      expect(store.user).toBeNull()

      await handler({ language: 'en' })

      expect(mockApi.patch).not.toHaveBeenCalled()
    })

    it('skips PATCH when language already matches user language', async () => {
      mockAuthState.isLoggedIn = true
      const handler = busHandlers.get('language:changed')!

      const store = useUserStore()
      store.user = { ...validUser, language: 'en' }

      await handler({ language: 'en' })

      expect(mockApi.patch).not.toHaveBeenCalled()
    })

    it('sends PATCH when language differs from user language', async () => {
      mockAuthState.isLoggedIn = true
      mockApi.patch.mockResolvedValue({ data: { success: true } })
      const handler = busHandlers.get('language:changed')!

      const store = useUserStore()
      store.user = { ...validUser, language: 'en' }

      await handler({ language: 'de' })

      expect(mockApi.patch).toHaveBeenCalledWith('/users/me', { language: 'de' })
    })

    it('skips PATCH when user is not logged in', async () => {
      mockAuthState.isLoggedIn = false
      const handler = busHandlers.get('language:changed')!

      await handler({ language: 'de' })

      expect(mockApi.patch).not.toHaveBeenCalled()
    })
  })

  describe('submitAccountDeletionFeedback', () => {
    it('posts the answer and returns its id', async () => {
      mockApi.post.mockResolvedValue({ data: { success: true, id: 'fb1' } })

      const res = await useUserStore().submitAccountDeletionFeedback({
        reason: 'technical_issue',
      })

      expect(mockApi.post).toHaveBeenCalledWith('/users/deletion-feedback', {
        reason: 'technical_issue',
      })
      expect(res).toEqual({ success: true, id: 'fb1' })
    })

    it('reports failure', async () => {
      mockApi.post.mockRejectedValue(new Error('nope'))

      const res = await useUserStore().submitAccountDeletionFeedback({
        reason: 'other',
        comment: 'Too quiet',
      })

      expect(res.success).toBe(false)
    })
  })

  describe('addAccountDeletionFeedbackComment', () => {
    it('patches the comment onto the answer and reports success', async () => {
      mockApi.patch.mockResolvedValue({ data: { success: true } })

      const res = await useUserStore().addAccountDeletionFeedbackComment('fb1', 'Upload failed')

      expect(mockApi.patch).toHaveBeenCalledWith('/users/deletion-feedback/fb1', {
        comment: 'Upload failed',
      })
      expect(res.success).toBe(true)
    })

    it('reports failure', async () => {
      mockApi.patch.mockRejectedValue(new Error('nope'))

      const res = await useUserStore().addAccountDeletionFeedbackComment('fb1', 'Upload failed')

      expect(res.success).toBe(false)
    })
  })
})
