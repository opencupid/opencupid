<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTimeoutFn } from '@vueuse/core'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'

import ProfileContent from '@/features/publicprofile/components/ProfileContent.vue'
import IconSmile from '@/assets/icons/emojis/smiling-emoji.svg'
import IconPass from '@/assets/icons/interface/cross.svg'
import { useSwipeCard, type SwipeOutcome } from '../composables/useSwipeCard'

/**
 * One person in the queue: their full profile, dragged sideways or answered
 * with the buttons below it.
 */
defineProps<{ item: MatchQueueItem }>()

const emit = defineEmits<{ smile: []; pass: [] }>()

const { t } = useI18n()

/** The buttons stay in place from card to card, so a double click hits the next one. */
const INPUT_DELAY_MS = 400

function send(outcome: SwipeOutcome) {
  if (outcome === 'smile') emit('smile')
  else emit('pass')
}

// Each person gets a new card, so this counts from when it appears.
const { isPending: isTooSoon } = useTimeoutFn(() => {}, INPUT_DELAY_MS)

/** A button or key press. Ignored on a card that has only just appeared. */
function answer(outcome: SwipeOutcome) {
  if (!isTooSoon.value) send(outcome)
}

const surface = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)

const { offsetX, isDragging, wasDragged } = useSwipeCard(surface, send)

const surfaceStyle = computed(() =>
  offsetX.value
    ? { transform: `translateX(${offsetX.value}px) rotate(${offsetX.value / 40}deg)` }
    : undefined
)

// The click that ends a drag must not also change the photo or follow a link.
function onClickCapture(event: MouseEvent) {
  if (!wasDragged.value) return
  event.preventDefault()
  event.stopPropagation()
}

defineExpose({
  answer,
  /** Focuses the profile, so the keyboard can scroll it. */
  focus: () => scroller.value?.focus({ preventScroll: true }),
})
</script>

<template>
  <article
    class="match-queue-card d-flex flex-column h-100"
    :aria-label="item.profile.publicName"
  >
    <div
      ref="surface"
      class="card-surface position-relative flex-grow-1 overflow-hidden d-flex flex-column"
      :class="{ dragging: isDragging }"
      :style="surfaceStyle"
      @click.capture="onClickCapture"
      @dragstart.prevent
    >
      <div
        v-if="item.smiledAtMe"
        class="smiled-at-me d-flex align-items-center gap-2 px-3 py-2"
      >
        <IconSmile class="svg-icon text-dating" />
        {{ t('interactions.they_liked_you') }}
      </div>
      <div
        ref="scroller"
        class="card-scroll flex-grow-1 overflow-auto hide-scrollbar"
        tabindex="-1"
      >
        <ProfileContent
          :profile="item.profile"
          photo-navigation="tap"
        />
      </div>
    </div>

    <div class="card-actions flex-shrink-0 d-flex justify-content-center gap-5 py-3">
      <BTooltip
        hover
        noninteractive
        placement="top"
        teleport-to="body"
      >
        <template #target="{ hide }">
          <BButton
            class="btn-icon-lg btn-shadow bg-secondary-subtle"
            variant="secondary"
            :aria-label="t('interactions.pass_button_title')"
            @click="(hide(), answer('pass'))"
          >
            <IconPass class="svg-icon-lg text-secondary" />
          </BButton>
        </template>
        {{ t('interactions.pass_button_title') }}
      </BTooltip>
      <BTooltip
        hover
        noninteractive
        placement="top"
        teleport-to="body"
      >
        <template #target="{ hide }">
          <BButton
            class="btn-icon-lg btn-shadow"
            variant="dating"
            :aria-label="t('interactions.send_a_like')"
            @click="(hide(), answer('smile'))"
          >
            <IconSmile class="svg-icon-lg" />
          </BButton>
        </template>
        {{ t('interactions.send_a_like') }}
      </BTooltip>
    </div>
  </article>
</template>

<style scoped lang="scss">
.card-surface {
  min-height: 0;
  border: 1px solid var(--bs-border-color);
  border-radius: var(--radius-lg);
  background-color: var(--bs-body-bg);
  // The shared shadows are too faint to lift the card off the same background.
  box-shadow: 0 0.25rem 1.25rem hsl(var(--shadow-color) / 30%);
  touch-action: pan-y;
  transition: transform 0.2s ease-out;

  &.dragging {
    transition: none;
  }
}

.smiled-at-me {
  background-color: var(--dating-tint);
}

.card-scroll {
  outline: none;
  overscroll-behavior: contain;
  // Lets the end of the profile scroll clear of the buttons.
  padding-bottom: 3rem;

  // A scrolling element starts over with every direction allowed, and the
  // carousel allows them all too: sideways is ours everywhere in the card.
  &,
  :deep(*) {
    touch-action: pan-y;
  }
}

// The buttons lie over the card's lower edge, which ends 2rem above the bottom:
// pulled up by their own height, with 1rem of padding above and below.
.card-actions {
  position: relative;
  z-index: 1;
  margin-top: -3rem;
  // The card can be dragged and scrolled between them.
  pointer-events: none;

  > * {
    pointer-events: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .card-surface {
    transition: none;
  }
}
</style>
