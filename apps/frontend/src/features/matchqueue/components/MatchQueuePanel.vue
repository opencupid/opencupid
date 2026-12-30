<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { TYPE, useToast } from 'vue-toastification'
import { useEventListener, useLocalStorage, usePreferredReducedMotion } from '@vueuse/core'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'
import type { InteractionEdgePair } from '@zod/interaction/interaction.dto'
import type { PublicProfile } from '@zod/profile/profile.dto'

import { defaultOptions as toastDefaults } from '@/lib/toast'
import { tracker } from '@/lib/umami'
import { useAuthStore } from '@/features/auth/stores/authStore'
import MatchPopup from '@/features/interaction/components/MatchPopup.vue'
import { useMatchQueueStore } from '../stores/matchQueueStore'
import type { SwipeOutcome } from '../composables/useSwipeCard'
import MatchQueueCard from './MatchQueueCard.vue'
import MatchQueueIntro from './MatchQueueIntro.vue'

/**
 * The match queue: one person at a time, to smile at or pass on. Covers the
 * browse area at every width (positioned by the parent).
 */
const emit = defineEmits<{ close: []; 'browse-map': [] }>()

const { t } = useI18n()
const toast = useToast()
const store = useMatchQueueStore()
const authStore = useAuthStore()

const introSeen = useLocalStorage('match-queue-intro-seen', false)

/** The person on the card. */
const front = computed(() => store.items[0])
const frontId = computed(() => front.value?.profile.id)
/** Who comes after them, waiting behind the card until it is dragged away. */
const next = computed(() => store.items[1])

void store.load()

// ── Matches ────────────────────────────────────────────────────────
// Kept apart from the queue, which moves on underneath. Shown one after the
// other; closed ones stay mounted so their pop-up can animate out.
const matches = shallowRef<{ profile: PublicProfile; pair: InteractionEdgePair }[]>([])
const closedMatches = ref(0)
const isMatchOpen = computed(() => closedMatches.value < matches.value.length)

// ── Smile and pass ─────────────────────────────────────────────────
// How the card in front is leaving. Null when it goes for another reason, e.g.
// making way for someone whose smile failed: then there is no animation.
const leaving = ref<SwipeOutcome | null>(null)
const reducedMotion = usePreferredReducedMotion()
const flyOff = computed(() => leaving.value !== null && reducedMotion.value !== 'reduce')

async function act(outcome: SwipeOutcome, item: MatchQueueItem) {
  // A card on its way out takes no more input.
  if (item.profile.id !== frontId.value) return

  leaving.value = outcome
  void nextTick(() => (leaving.value = null))

  if (outcome === 'smile') await smile(item)
  else await pass(item)
}

// Bound to their person, not to whoever is in front when the event arrives.
const cardProps = computed(() => {
  const item = front.value
  return (
    item && {
      item,
      onSmile: () => act('smile', item),
      onPass: () => act('pass', item),
    }
  )
})

/**
 * One toast at a time, so that quick swipes don't pile them up over the card.
 * The next one takes over the toast on screen, and passing the timeout starts
 * its time again.
 */
function showToast(content: string) {
  const options = { type: TYPE.ERROR, timeout: toastDefaults.timeout }
  toast.update('match-queue', { content, options }, true)
}

async function smile(item: MatchQueueItem) {
  const { profile } = item
  tracker.track('interaction-create-like', { anonymous: true, source: 'queue' })
  const result = await store.smile(item)
  if (!result.success) {
    showToast(t('interactions.like_error'))
    return
  }
  shownIds.delete(profile.id)
  if (result.data?.isMatch) matches.value = [...matches.value, { profile, pair: result.data }]
}

async function pass(item: MatchQueueItem) {
  tracker.track('interaction-pass', { source: 'queue' })
  const result = await store.pass(item)
  if (result.success) shownIds.delete(item.profile.id)
  else showToast(t('interactions.like_error'))
}

// Capturing, so a focused photo carousel doesn't act on the same key.
useEventListener(
  window,
  'keydown',
  (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    // Alt+Left is the browser's back; a held key would run through the queue.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return
    if (!introSeen.value || !front.value || isMatchOpen.value) return
    event.preventDefault()
    event.stopPropagation()
    card.value?.answer(event.key === 'ArrowRight' ? 'smile' : 'pass')
  },
  { capture: true }
)

// ── The card in front ──────────────────────────────────────────────
const panel = ref<HTMLElement | null>(null)
const card = ref<InstanceType<typeof MatchQueueCard> | null>(null)

// Acting removes the focused button along with its card. Focus elsewhere, e.g.
// in the match pop-up, is left alone.
watch(
  [frontId, introSeen],
  () => {
    const focused = document.activeElement
    if (isMatchOpen.value || (focused !== document.body && !panel.value?.contains(focused))) return
    card.value?.focus()
  },
  { flush: 'post' }
)

// Someone who comes back because saving failed is not marked again; someone a
// reload brings back after a smile or pass is.
const shownIds = new Set<string>()
let shownSaved: Promise<unknown> = Promise.resolve()
// Behind the intro nobody has been seen yet.
watch(
  () => (introSeen.value ? frontId.value : undefined),
  (id) => {
    if (!id || shownIds.has(id)) return
    shownIds.add(id)
    shownSaved = Promise.all([shownSaved, store.markShown(id)])
  },
  { immediate: true }
)

onUnmounted(async () => {
  await shownSaved
  // Logging out unmounts the panel too.
  if (authStore.isLoggedIn) await store.refreshStatus()
})
</script>

<template>
  <section
    ref="panel"
    class="match-queue-panel d-flex flex-column bg-body"
    :aria-label="t('match_queue.title')"
  >
    <header
      class="position-relative p-3 border-bottom"
      :inert="isMatchOpen || undefined"
    >
      <h1 class="h6 mb-0 text-center">{{ t('match_queue.title') }}</h1>
      <button
        type="button"
        class="btn-close position-absolute top-50 end-0 translate-middle-y me-3"
        :aria-label="t('uicomponents.close_button_title')"
        @click="emit('close')"
      />
    </header>

    <div class="stage-wrapper position-relative flex-grow-1">
      <div
        class="stage-area h-100 overflow-hidden"
        :inert="!introSeen || isMatchOpen || undefined"
      >
        <div class="stage position-relative h-100 mx-auto p-2 pb-0">
          <Transition
            :name="`card-${leaving}`"
            :css="flyOff"
          >
            <MatchQueueCard
              v-if="cardProps"
              ref="card"
              :key="frontId"
              v-bind="cardProps"
            />
          </Transition>

          <!-- Only to look at: whoever moves to the front gets a new card. -->
          <MatchQueueCard
            v-if="next"
            :key="next.profile.id"
            class="next-card"
            :item="next"
            inert
            aria-hidden="true"
          />

          <div
            v-if="!front"
            class="state h-100 d-flex flex-column align-items-center justify-content-center text-center p-4"
          >
            <div
              v-if="store.isLoading"
              role="status"
            >
              <BSpinner />
              <span class="visually-hidden">{{ t('uicomponents.loading.loading') }}</span>
            </div>

            <template v-else-if="store.isCaughtUp">
              <h2 class="h4">{{ t('match_queue.empty_title') }}</h2>
              <p class="text-muted">{{ t('match_queue.empty_text') }}</p>
              <BButton
                variant="primary"
                @click="emit('browse-map')"
              >
                {{ t('match_queue.empty_button') }}
              </BButton>
            </template>

            <!-- Neither loading nor caught up: the load failed. -->
            <div
              v-else
              role="alert"
            >
              <h2 class="h4 mb-3">{{ t('uicomponents.error.title') }}</h2>
              <BButton
                variant="primary"
                @click="store.load()"
              >
                {{ t('match_queue.retry_button') }}
              </BButton>
            </div>
          </div>
        </div>
      </div>

      <MatchQueueIntro
        v-if="!introSeen"
        @dismiss="introSeen = true"
      />
    </div>

    <MatchPopup
      v-for="({ profile, pair }, index) in matches"
      :key="index"
      :show="index === closedMatches"
      :profile="profile"
      :match="pair"
      @close="closedMatches = index + 1"
    />
  </section>
</template>

<style scoped lang="scss">
.stage-wrapper {
  min-height: 0;
}
.stage {
  max-width: 26rem;
  // Keeps the next card's z-index in here.
  isolation: isolate;
}

// Exactly behind the card in front. Don't scale it: the photo carousel measures
// itself on mount and would keep the wrong width.
.next-card {
  position: absolute;
  inset: 0.5rem 0.5rem 0;
  height: auto !important;
  z-index: -1;
  opacity: 0.5;

  :deep(.card-actions) {
    visibility: hidden;
  }
  // It would darken the shadow of the card in front.
  :deep(.card-surface) {
    box-shadow: none;
  }
}

// The card that leaves lies over the next one, whose buttons are in the same
// place: only the profile flies off.
.card-smile-leave-active,
.card-pass-leave-active {
  position: absolute;
  inset: 0.5rem 0.5rem 0;
  height: auto !important;
  z-index: 2;
  pointer-events: none;
  transition: transform 0.25s ease-in;

  :deep(.card-actions) {
    visibility: hidden;
  }
}
.card-smile-leave-to {
  transform: translateX(120vw) rotate(10deg);
}
.card-pass-leave-to {
  transform: translateX(-120vw) rotate(-10deg);
}
</style>
