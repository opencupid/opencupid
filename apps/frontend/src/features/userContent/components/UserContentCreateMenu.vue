<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { BButton, BPopover } from 'bootstrap-vue-next'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faCalendarPlus } from '@fortawesome/free-solid-svg-icons'

import IconAdd from '@/assets/icons/interface/plus.svg'
import IconPost from '@/assets/icons/interface/post-it.svg'
import IconCommunity from '@/assets/icons/interface/community.svg'

withDefaults(
  defineProps<{
    /** Classes applied to the trigger BButton. Same shape as Vue's `class` binding. */
    triggerClass?: HTMLAttributes['class']
  }>(),
  {
    triggerClass: 'btn-icon-lg btn-shadow',
  }
)

defineEmits<{
  (e: 'create:post'): void
  (e: 'create:event'): void
  (e: 'create:community'): void
}>()
</script>

<template>
  <div class="user-content-create-menu">
    <!-- The wrapper gives the parent's class one root element to land on. -->
    <BPopover
      click
      teleport-to="body"
      placement="left"
      close-on-hide
      :boundary-padding="20"
      body-class="p-1"
    >
      <template #title="{ hide }">
        <div class="d-flex align-items-center justify-content-between">
          <span>{{ $t('posts.actions.create_cta_title') }}</span>
          <BButton
            :variant="null"
            size="sm"
            class="btn-close"
            :aria-label="$t('uicomponents.close_button_title')"
            @click="hide()"
          />
        </div>
      </template>
      <template #target="{ visible }">
        <BButton
          :class="triggerClass"
          variant="primary"
          :aria-expanded="visible"
          :aria-label="$t('posts.actions.create_cta_title')"
        >
          <IconAdd class="svg-icon" />
        </BButton>
      </template>
      <template #default="{ hide }">
        <div class="popover-tiles create-menu-tiles p-1">
          <BButton
            size="lg"
            variant="post-light"
            @click="(hide(), $emit('create:post'))"
          >
            <IconPost class="svg-icon-lg" />
            <div class="popover-tile-label mt-1">
              {{ $t('posts.actions.create_advert_cta_title') }}
            </div>
          </BButton>
          <BButton
            size="lg"
            variant="event-light"
            @click="(hide(), $emit('create:event'))"
          >
            <FontAwesomeIcon
              :icon="faCalendarPlus"
              class="svg-icon-lg"
            />
            <div class="popover-tile-label mt-1">
              {{ $t('posts.actions.create_event_cta_title') }}
            </div>
          </BButton>
          <BButton
            size="lg"
            variant="community-light"
            @click="(hide(), $emit('create:community'))"
          >
            <IconCommunity class="svg-icon-lg" />
            <div class="popover-tile-label mt-1">
              {{ $t('posts.actions.create_community_cta_title') }}
            </div>
          </BButton>
        </div>
      </template>
    </BPopover>
  </div>
</template>

<style scoped lang="scss">
.create-menu-tiles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.25rem;
}
</style>
