<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import type { UserContentMetadata } from '@zod/userContent/userContent.dto'
import PostIt from '@/features/shared/ui/PostIt.vue'
import EventTeaser from '@/features/events/components/EventTeaser.vue'
import CommunityTeaser from '@/features/community/components/CommunityTeaser.vue'
import IconExpand from '@/assets/icons/arrows/chevrons-up.svg'
import IconCollapse from '@/assets/icons/arrows/chevrons-down.svg'
import { tagsDataAttr } from '@/features/shared/contentTags'

const props = defineProps<{
  items: UserContentMetadata[]
}>()

const emit = defineEmits<{
  (e: 'item:select', item: UserContentMetadata): void
  /** Height in px the panel covers at the bottom of the screen; 0 while hidden. */
  (e: 'height:changed', height: number): void
}>()

function handleClick(item: UserContentMetadata) {
  emit('item:select', item)
}

const isExpanded = ref(false)

function toggleExpanded() {
  isExpanded.value = !isExpanded.value
}

function onWheel(e: WheelEvent) {
  if (isExpanded.value) return
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
  const el = e.currentTarget as HTMLElement
  el.scrollLeft += e.deltaY
  e.preventDefault()
}

const isVisible = computed(() => props.items.length > 0)

// The offcanvas root is teleported and not ours to ref, so it's reached
// from the header slot content.
const headerEl = ref<HTMLElement | null>(null)
const panelEl = computed(() => headerEl.value?.closest<HTMLElement>('.offcanvas') ?? null)
const panelHeight = ref(0)
useResizeObserver(panelEl, ([entry]) => {
  panelHeight.value = (entry!.target as HTMLElement).offsetHeight
})
watch(
  () => (isVisible.value ? panelHeight.value : 0),
  (height) => emit('height:changed', height),
  { immediate: true }
)
</script>

<template>
  <BOffcanvas
    :show="isVisible"
    no-backdrop
    no-trap
    no-close-on-esc
    :focus="false"
    placement="bottom"
    body-class="p-0 d-flex overflow-hidden"
    header-class="py-1"
    class="nearby-features-panel"
    :class="{ expanded: isExpanded }"
    style="z-index: 1005"
  >
    <template #header>
      <div
        ref="headerEl"
        class="d-flex align-items-center justify-content-center w-100"
      >
        <BButton
          variant="link-secondary"
          class="p-0 m-0"
          @click="toggleExpanded"
        >
          <IconExpand
            class="svg-icon"
            v-if="!isExpanded"
          />
          <IconCollapse
            class="svg-icon"
            v-else
          />
        </BButton>
      </div>
    </template>
    <div
      class="nearby-items d-flex flex-grow-1 min-w-0"
      @wheel="onWheel"
    >
      <div
        v-for="item in items"
        :key="item.id"
        class="user-select-none col-12 col-sm-6 col-md-4 col-lg-3 p-1"
        :data-tags="tagsDataAttr(item.tags)"
        @click="handleClick(item)"
      >
        <PostIt
          v-if="item.kind === 'post'"
          class="cursor-pointer p-2 post-content"
          :id="item.id"
          variant="post"
        >
          {{ item.content.substring(0, 120) }}
        </PostIt>
        <PostIt
          v-else-if="item.kind === 'event'"
          class="cursor-pointer p-2 post-content"
          :id="item.id"
          variant="event"
        >
          <EventTeaser
            :item="item"
            class="p-2"
          />
        </PostIt>
        <PostIt
          v-else-if="item.kind === 'community'"
          class="cursor-pointer p-2 post-content"
          :id="item.id"
          variant="community"
        >
          <CommunityTeaser :item="item" />
        </PostIt>
      </div>
    </div>
  </BOffcanvas>
</template>

<style scoped lang="scss">
/* In-template elements — reached via scoped data-v hash. */
.nearby-items {
  flex-wrap: nowrap;
  overflow-x: auto;
  overflow-y: hidden;

  & > * {
    flex-shrink: 0;
  }
}

.post-content {
  overflow: hidden;
  font-family: 'Patrick Hand', cursive;
  font-size: 0.95rem;
  line-height: 1rem;
}

/* Override PostIt's 150px min-height — our teaser cards size to content. */
.nearby-items :deep(.post-it-wrapper) {
  min-height: 0;
}
</style>

<style lang="scss">
/*
 * Rules targeting the BOffcanvas root (.nearby-features-panel) must be
 * unscoped — the element is teleported to <body> without our data-v hash.
 * Descendant selectors that cross the teleport boundary also belong here.
 */
@import 'bootstrap/scss/functions';
@import 'bootstrap/scss/variables';
@import 'bootstrap/scss/mixins';

.nearby-features-panel.offcanvas {
  height: auto;
  max-height: 15vh;
  transition: max-height 200ms ease;
  box-shadow: 0 -4px 12px rgba(0, 0, 0, 0.15);

  @include media-breakpoint-up(lg) {
    max-height: 10vh;
  }

  @include media-breakpoint-up(xl) {
    max-height: 15vh;
  }

  &.expanded {
    max-height: 60vh;

    @include media-breakpoint-up(md) {
      max-height: 50vh;
    }

    @include media-breakpoint-up(lg) {
      max-height: 50vh;
    }

    @include media-breakpoint-up(xl) {
      max-height: 30vh;
    }
  }
}

.nearby-features-panel.expanded .nearby-items {
  flex-wrap: wrap;
  overflow-x: hidden;
  overflow-y: auto;
}
</style>
