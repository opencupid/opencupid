<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import IconSmile from '@/assets/icons/emojis/smiling-emoji.svg'

/** First visit: smiles sent from the queue are anonymous. */
const emit = defineEmits<{ dismiss: [] }>()

const { t } = useI18n()
</script>

<template>
  <div
    class="match-queue-intro h-100 d-flex flex-column align-items-center justify-content-center text-center p-4"
  >
    <div class="intro-icon text-dating mb-3">
      <IconSmile class="svg-icon-100" />
    </div>
    <h2 class="h4">{{ t('match_queue.intro_title') }}</h2>
    <p class="mb-4">{{ t('interactions.anonymous_like_explanation') }}</p>
    <BButton
      variant="primary"
      @click="emit('dismiss')"
    >
      {{ t('match_queue.intro_button') }}
    </BButton>
  </div>
</template>

<style scoped>
.intro-icon {
  width: 5rem;
  height: 5rem;
}
</style>
