import { ref } from 'vue'
import { defineStore } from 'pinia'
import { api, safeApiCall } from '@/lib/api'
import { bus } from '@/lib/bus'
import { useAuthStore } from '@/features/auth/stores/authStore'
import {
  storeSuccess,
  storeError,
  type StoreResponse,
  type StoreVoidSuccess,
  type StoreError,
} from '@/store/helpers'

import {
  type AccountDeletionFeedbackPayload,
  type SettingsUser,
  SettingsUserSchema,
} from '@zod/user/user.dto'
import type {
  GetUserSettingsResponse,
  UpdateUserLanguageResponse,
  RequestAccountDeletionResponse,
  DeleteAccountResponse,
  AccountDeletionFeedbackResponse,
  AccountDeletionFeedbackCommentResponse,
} from '@zod/apiResponse.dto'

export const useUserStore = defineStore('user', () => {
  const user = ref<SettingsUser | null>(null)
  const isLoading = ref(false)

  async function fetchUser(): Promise<StoreResponse<SettingsUser>> {
    isLoading.value = true
    try {
      const res = await safeApiCall(() => api.get<GetUserSettingsResponse>('/users/me'))
      const parsed = SettingsUserSchema.parse(res.data.user)
      user.value = parsed
      return storeSuccess(parsed)
    } catch (error) {
      return storeError(error, 'Failed to fetch user')
    } finally {
      isLoading.value = false
    }
  }

  async function updateLanguage(language: string): Promise<StoreVoidSuccess | StoreError> {
    isLoading.value = true
    try {
      await safeApiCall(() => api.patch<UpdateUserLanguageResponse>('/users/me', { language }))
      if (user.value) {
        user.value = { ...user.value, language }
      }
      return storeSuccess()
    } catch (error) {
      return storeError(error, 'Failed to update language')
    } finally {
      isLoading.value = false
    }
  }

  /** Emails the user a link that deletes their account when opened. */
  async function requestAccountDeletion(): Promise<StoreVoidSuccess | StoreError> {
    try {
      await safeApiCall(() =>
        api.post<RequestAccountDeletionResponse>('/users/me/deletion-request')
      )
      return storeSuccess()
    } catch (error) {
      return storeError(error, 'Failed to request account deletion')
    }
  }

  /** `token` comes from the link in the account deletion email. */
  async function deleteAccount(token: string): Promise<StoreVoidSuccess | StoreError> {
    isLoading.value = true
    try {
      await safeApiCall(() => api.delete<DeleteAccountResponse>('/users/me', { data: { token } }))
      return storeSuccess()
    } catch (error) {
      return storeError(error, 'Failed to delete account')
    } finally {
      isLoading.value = false
    }
  }

  async function submitAccountDeletionFeedback(
    payload: AccountDeletionFeedbackPayload
  ): Promise<{ success: true; id: string } | StoreError> {
    try {
      const res = await safeApiCall(() =>
        api.post<AccountDeletionFeedbackResponse>('/users/deletion-feedback', payload)
      )
      return { success: true, id: res.data.id }
    } catch (error) {
      return storeError(error, 'Failed to submit feedback')
    }
  }

  async function addAccountDeletionFeedbackComment(
    id: string,
    comment: string
  ): Promise<StoreVoidSuccess | StoreError> {
    try {
      await safeApiCall(() =>
        api.patch<AccountDeletionFeedbackCommentResponse>(`/users/deletion-feedback/${id}`, {
          comment,
        })
      )
      return storeSuccess()
    } catch (error) {
      return storeError(error, 'Failed to submit feedback')
    }
  }

  return {
    user,
    isLoading,
    fetchUser,
    updateLanguage,
    requestAccountDeletion,
    deleteAccount,
    submitAccountDeletionFeedback,
    addAccountDeletionFeedbackComment,
  }
})

// Module-level bus listeners (run once when module is imported)
let lastSyncedLanguage: string | null = null
bus.on('language:changed', async ({ language }) => {
  const authStore = useAuthStore()
  if (!authStore.isLoggedIn) return
  if (language === lastSyncedLanguage) return
  const store = useUserStore()
  if (!store.user) return
  if (store.user.language === language) {
    lastSyncedLanguage = language
    return
  }
  const result = await store.updateLanguage(language)
  if (result.success) lastSyncedLanguage = language
})

bus.on('auth:logout', () => {
  const store = useUserStore()
  store.user = null
  lastSyncedLanguage = null
})
