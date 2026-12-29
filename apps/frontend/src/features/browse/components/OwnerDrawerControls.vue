<script setup lang="ts">
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import { useMatchQueueStore } from '@/features/matchqueue/stores/matchQueueStore'
import { useNotificationState } from '@/features/app/composables/useNotificationState'
import ProfileImage from '@/features/images/components/ProfileImage.vue'
import NotificationDot from '@/features/shared/ui/NotificationDot.vue'
import IconSmile from '@/assets/icons/emojis/smiling-emoji.svg'
import IconMessage from '@/assets/icons/interface/message.svg'
import IconUser from '@/assets/icons/interface/user.svg'
import { useRouter } from 'vue-router'
import UserContentCreateSpeedDial from '@/features/userContent/components/UserContentCreateSpeedDial.vue'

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
  <div class="owner-drawer-controls d-flex flex-column flex-md-row gap-2">
    <BButton
      variant="light"
      class="btn-rounded shadow overflow-hidden order-1 order-md-1"
      :aria-label="$t('nav.inbox')"
      @click="$emit('open:inbox')"
    >
      <NotificationDot :show="hasUnreadMessages || hasMatchNotifications">
        <IconMessage class="svg-icon" />
      </NotificationDot>
    </BButton>

    <BButton
      v-if="ownerProfileStore.profile?.isDatingActive"
      variant="light"
      class="btn-rounded shadow overflow-hidden order-1 order-md-1"
      :aria-label="$t('nav.matches')"
      @click="$emit('open:matches')"
    >
      <NotificationDot :show="matchQueueStore.hasNew">
        <IconSmile class="svg-icon" />
      </NotificationDot>
    </BButton>

    <BButton
      variant="light"
      class="btn-rounded p-0 shadow overflow-hidden order-md-2"
      :aria-label="$t('nav.profile')"
      @click="$emit('open:profile')"
    >
      <ProfileImage
        v-if="ownerProfileStore.profile?.profileImages?.length"
        :profile="ownerProfileStore.profile"
        variant="thumb"
        class="img-fluid w-100 h-100"
      />
      <IconUser
        v-else
        class="svg-icon"
      />
    </BButton>

    <UserContentCreateSpeedDial
      class="order-2 order-md-0"
      trigger-class="btn-rounded shadow"
      action-class="btn-rounded shadow"
      @create:post="openCreatePost"
      @create:event="openCreateEvent"
      @create:community="openCreateCommunity"
    />
  </div>
</template>
