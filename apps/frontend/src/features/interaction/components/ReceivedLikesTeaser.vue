<script setup lang="ts">
import { computed } from 'vue'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faXmark } from '@fortawesome/free-solid-svg-icons'
import RevealedLikeCard from './RevealedLikeCard.vue'
import AnonymousLikeCard from './AnonymousLikeCard.vue'
import type { InboxItem } from '@zod/interaction/interaction.dto'

const props = defineProps<{ items: InboxItem[] }>()
defineEmits<{
  (e: 'select:profile', profileId: string): void
  (e: 'hide', id: string): void
}>()

const haveAnonymousLikes = computed(() => props.items.some((item) => !item.profile))
</script>

<template>
  <div>
    <p class="text-center mb-2">
      {{ $t('matches.notifications.you_have_likes', { count: items.length }) }}
    </p>
    <BRow
      class="g-2"
      cols="3"
      cols-sm="4"
      cols-md="4"
      cols-lg="4"
    >
      <template
        v-for="{ id, profile } in items"
        :key="id"
      >
        <BCol
          v-if="profile"
          class="position-relative clickable"
        >
          <button
            type="button"
            class="btn btn-secondary btn-rounded hide-like"
            :aria-label="$t('matches.hide_like')"
            :title="$t('matches.hide_like')"
            data-testid="hide-received-like"
            @click.stop="$emit('hide', id)"
          >
            <FontAwesomeIcon :icon="faXmark" />
          </button>
          <div class="like-card dating p-2">
            <RevealedLikeCard
              :profile="profile"
              @click="$emit('select:profile', profile.id)"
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
