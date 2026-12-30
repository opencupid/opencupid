<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthLayout from '@/features/auth/components/AuthLayout.vue'
import { useAuthStore } from '@/features/auth/stores/authStore'
import { useUserStore } from '@/store/userStore'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const userStore = useUserStore()

const failed = ref(false)

// Opening the emailed link is the confirmation: delete right away, then show
// the exit survey.
onMounted(async () => {
  const result = await userStore.deleteAccount(String(route.query.token ?? ''))
  if (!result.success) {
    failed.value = true
    return
  }
  await authStore.logout()
  router.replace({ name: 'AccountDeleted' })
})

async function goToLogin() {
  // The router guard bounces signed-in users from Login to Browse.
  await authStore.logout()
  router.push({ name: 'Login' })
}
</script>

<template>
  <AuthLayout>
    <div class="text-center py-4">
      <template v-if="failed">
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
      <BSpinner v-else />
    </div>
  </AuthLayout>
</template>
