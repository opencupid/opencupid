<script setup lang="ts">
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import { useMatchQueueStore } from '@/features/matchqueue/stores/matchQueueStore'
import { useNotificationState } from '@/features/app/composables/useNotificationState'
import ProfileImage from '@/features/images/components/ProfileImage.vue'
import NotificationDot from '@/features/shared/ui/NotificationDot.vue'
import IconCards from '@/assets/icons/interface/cards-heart.svg'
import IconMessage from '@/assets/icons/interface/message.svg'
import IconUser from '@/assets/icons/interface/user.svg'
import { useRouter } from 'vue-router'
import UserContentCreateMenu from '@/features/userContent/components/UserContentCreateMenu.vue'

defineOptions({ name: 'OwnerDrawerControls' })

defineEmits<{
  'open:inbox': []
  'open:profile': []
  'open:matches': []
}>()

const ownerProfileStore = useOwnerProfileStore()
const matchQueueStore = useMatchQueueStore()
const { hasUnreadMessages, hasMatchNotifications } = useNotificationState()

const router = useRouter()

function openCreatePost() {
  router.push({ name: 'MeCreatePost' })
}

function openCreateEvent() {
  router.push({ name: 'MeCreateEvent' })
}

function openCreateCommunity() {
  router.push({ name: 'MeCreateCommunity' })
}
</script>

<template>
  <div class="owner-drawer-controls tool-panel d-flex flex-column flex-md-row">
    <button
      type="button"
      class="owner-avatar tool-panel-cell order-md-2"
      :aria-label="$t('nav.profile')"
      @click="$emit('open:profile')"
    >
      <span
        v-if="ownerProfileStore.profile?.profileImages?.length"
        class="owner-avatar__photo overflow-hidden"
      >
        <ProfileImage
          :profile="ownerProfileStore.profile"
          variant="thumb"
          class="img-fluid w-100 h-100"
        />
      </span>
      <IconUser
        v-else
        class="svg-icon"
      />
    </button>

    <button
      type="button"
      class="tool-panel-cell order-md-1"
      :aria-label="$t('nav.inbox')"
      @click="$emit('open:inbox')"
    >
      <NotificationDot :show="hasUnreadMessages || hasMatchNotifications">
        <IconMessage class="svg-icon" />
      </NotificationDot>
    </button>

    <button
      v-if="ownerProfileStore.profile?.isDatingActive"
      type="button"
      class="tool-panel-cell order-md-1"
      :aria-label="$t('nav.matches')"
      @click="$emit('open:matches')"
    >
      <NotificationDot :show="matchQueueStore.hasNew">
        <IconCards class="svg-icon" />
      </NotificationDot>
    </button>

    <UserContentCreateMenu
      class="owner-create order-md-0"
      trigger-class="tool-panel-cell"
      @create:post="openCreatePost"
      @create:event="openCreateEvent"
      @create:community="openCreateCommunity"
    />
  </div>
</template>

<style scoped lang="scss">
@import 'bootstrap/scss/functions';
@import 'bootstrap/scss/variables';
@import 'bootstrap/scss/mixins/breakpoints';

.owner-avatar__photo {
  width: 1.9rem;
  height: 1.9rem;
  border-radius: 50%;

  :deep(img) {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

// The "+" is filled, so it needs no separator.
.owner-drawer-controls > .owner-create {
  border: 0;
}

// From md the panel is a row, shown as create, inbox, matches, avatar: the
// DOM (phone) order reversed at both ends, so separators and corners move.
@include media-breakpoint-up(md) {
  .owner-drawer-controls > * {
    border-top: 0;
    border-left: 1px solid var(--bs-border-color);
  }

  .owner-drawer-controls > .owner-create {
    border-left: 0;
  }

  .owner-drawer-controls > .owner-avatar.tool-panel-cell {
    border-radius: 0 var(--tool-panel-radius) var(--tool-panel-radius) 0;
  }

  .owner-drawer-controls > .owner-create :deep(.tool-panel-cell) {
    border-radius: var(--tool-panel-radius) 0 0 var(--tool-panel-radius);
  }
}
</style>
