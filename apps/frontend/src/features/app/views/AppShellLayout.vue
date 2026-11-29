<script setup lang="ts">
import { provide } from 'vue'
import { storeToRefs } from 'pinia'
import OwnerDrawerOrchestrator from '@/features/app/components/OwnerDrawerOrchestrator.vue'
import DetailPanelOrchestrator from '@/features/app/components/DetailPanelOrchestrator.vue'
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import { useAuthStore } from '@/features/auth/stores/authStore'

defineOptions({ name: 'AppShellLayout' })

const { profile } = storeToRefs(useOwnerProfileStore())
provide('viewerProfile', profile)

// The shell lives exactly as long as the session. Logging out (or the session
// expiring) unmounts it at once, so the kept-alive map and the drawers cannot
// send requests in the gap before the router leaves for the Login page.
const { isLoggedIn } = storeToRefs(useAuthStore())
</script>

<template>
  <div
    v-if="isLoggedIn"
    class="auth-layout d-flex vh-100 overflow-hidden"
  >
    <!-- Route content -->
    <div class="flex-grow-1 overflow-hidden">
      <RouterView v-slot="{ Component }">
        <KeepAlive :include="['AppShell']">
          <component :is="Component" />
        </KeepAlive>
      </RouterView>
    </div>

    <OwnerDrawerOrchestrator />
    <DetailPanelOrchestrator />
  </div>
</template>

<style>
.nearby-features-panel {
  /* below detail-panel */
  z-index: 1040;
}
</style>
