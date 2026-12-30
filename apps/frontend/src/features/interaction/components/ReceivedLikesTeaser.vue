<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useDocumentVisibility } from '@vueuse/core'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faXmark } from '@fortawesome/free-solid-svg-icons'
import { useInteractionsViewModel } from '../composables/useInteractionsViewModel'
import RevealedLikeCard from './RevealedLikeCard.vue'
import AnonymousLikeCard from './AnonymousLikeCard.vue'
import type { ReceivedLike } from '@zod/interaction/interaction.dto'

const {
  receivedLikes,
  receivedLikesCount,
  haveReceivedLikes,
  refreshInteractions,
  hideReceivedLike,
  markReceivedLikesSeen,
} = useInteractionsViewModel()

const haveAnonymousLikes = computed(() => receivedLikes.value.some((like) => !like.profile))

onMounted(() => refreshInteractions())

const emit = defineEmits<{
  (e: 'interaction:selected', like: ReceivedLike): void
}>()

// No live updates reach a hidden tab, so the list is refreshed on return to it.
const visibility = useDocumentVisibility()
watch(visibility, () => {
  if (visibility.value === 'visible') refreshInteractions()
})

// Every smile received so far is marked, so only a list just loaded may do it.
watch(receivedLikes, () => {
  if (visibility.value === 'visible' && haveReceivedLikes.value) markReceivedLikesSeen()
})
</script>

<template>
  <div v-if="haveReceivedLikes">
    <p class="text-center mb-2">
      {{ $t('matches.notifications.you_have_likes', { count: receivedLikesCount }) }}
    </p>
    <BRow
      class="g-2"
      cols="3"
      cols-sm="4"
      cols-md="4"
      cols-lg="4"
    >
      <template
        v-for="like in receivedLikes"
        :key="like.id"
      >
        <BCol
          v-if="like.profile"
          class="position-relative clickable"
        >
          <button
            type="button"
            class="btn btn-secondary btn-rounded hide-like"
            :aria-label="$t('matches.hide_like')"
            :title="$t('matches.hide_like')"
            data-testid="hide-received-like"
            @click.stop="hideReceivedLike(like.id)"
          >
            <FontAwesomeIcon :icon="faXmark" />
          </button>
          <div class="like-card dating p-2">
            <RevealedLikeCard
              :profile="like.profile"
              @click="emit('interaction:selected', like)"
            />
          </div>
        </BCol>
      </template>
      <!-- One card stands for all anonymous likes -->
      <BCol v-if="haveAnonymousLikes">
        <div class="like-card dating p-2">
          <AnonymousLikeCard />
        </div>
      </BCol>
    </BRow>
  </div>
</template>

<style scoped>
.hide-like {
  position: absolute;
  top: -0.25rem;
  right: -0.25rem;
  z-index: 1;
  width: 1rem;
  height: 1rem;
  padding: 0;
  font-size: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.like-card:hover {
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.15);
}
.like-card {
  border-radius: var(--bs-border-radius-lg);
}
</style>
