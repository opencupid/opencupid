<script setup lang="ts">
import ProfileImage from '@/features/images/components/ProfileImage.vue'
import type { ProfileSummary } from '@zod/profile/profile.dto'
// import { useI18n } from 'vue-i18n';
// const { t } = useI18n()

defineEmits<{
  (e: 'closeToast'): void
}>()

defineProps<{
  profile: ProfileSummary
  toastId: number | string
}>()
</script>

<template>
  <div class="d-flex align-items-center clickable">
    <div class="profile-thumbnail me-2">
      <ProfileImage
        :profile="profile"
        variant="thumb"
      />
    </div>
    <span>
      <!-- You matched with someone! -->
      {{ $t('matches.you_matched_with', { name: profile.publicName || 'someone' }) }}
    </span>
  </div>
</template>
