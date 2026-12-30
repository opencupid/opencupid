<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthLayout from '@/features/auth/components/AuthLayout.vue'
import { useAuthStore } from '@/features/auth/stores/authStore'
import { loginRoute } from '@/router/loginRedirect'
import { useUserStore } from '@/store/userStore'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const userStore = useUserStore()

const failureStatus = ref<number>()

// Opening the emailed link is the confirmation: delete right away, then show
// the exit survey.
onMounted(async () => {
  const result = await userStore.deleteAccount(String(route.query.token ?? ''))
  if (!result.success) {
    failureStatus.value = result.status
    return
  }
  await authStore.logout()
  router.replace({ name: 'AccountDeleted' })
})

async function goToLogin() {
  // Captured before logout. A 403 link is valid for another account, so keep it.
  const target = failureStatus.value === 403 ? loginRoute(route) : { name: 'Login' }
  // The router guard bounces signed-in users from Login to Browse.
  await authStore.logout()
  // A dead (400) link gets no redirect: it would only fail again after login.
  router.push(target)
}
</script>

<template>
  <AuthLayout>
    <div class="text-center py-4">
      <template v-if="failureStatus === 400 || failureStatus === 403">
        <p data-testid="deletion-failed">
          {{ $t('account_deleted.confirm_link_invalid') }}
        </p>
        <BButton
          variant="primary"
          data-testid="go-to-login"
          @click="goToLogin"
        >
          {{ $t('emails.login_link.callToActionLabel') }}
        </BButton>
      </template>
      <p
        v-else-if="failureStatus"
        data-testid="deletion-failed"
      >
        {{ $t('account_deleted.submit_error') }}
      </p>
      <BSpinner v-else />
    </div>
  </AuthLayout>
</template>
