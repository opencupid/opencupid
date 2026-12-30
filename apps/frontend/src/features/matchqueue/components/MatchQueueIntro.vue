<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import IconCards from '@/assets/icons/interface/cards-heart.svg'

/** First visit: smiles sent from the queue are anonymous. */
const emit = defineEmits<{ dismiss: [] }>()

const { t } = useI18n()
</script>

<template>
  <div
    class="match-queue-intro position-absolute top-0 start-0 w-100 h-100 d-flex overflow-auto p-3"
  >
    <div
      class="intro-box d-flex flex-column align-items-center text-center bg-body rounded-4 shadow m-auto p-4"
    >
      <div class="intro-icon text-dating mb-3">
        <IconCards class="svg-icon-100" />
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
  </div>
</template>

<style scoped>
.match-queue-intro {
  background-color: rgba(var(--bs-dark-rgb), 0.5);
}

.intro-box {
  max-width: 22rem;
}

.intro-icon {
  width: 5rem;
  height: 5rem;
}
</style>
