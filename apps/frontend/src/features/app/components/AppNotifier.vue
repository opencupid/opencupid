<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { bus } from '@/lib/bus'
import { useToast } from 'vue-toastification'
import messageReceivedUrl from '@/assets/audio/message-received.mp3'

const messageSound = new Audio(messageReceivedUrl)

const router = useRouter()

import { type MessageDTO } from '@zod/messaging/messaging.dto'
import type { ProfileSummary } from '@zod/profile/profile.dto'

import ApiErrorOverlay from './ApiErrorOverlay.vue'
import NetworkOfflineOverlay from './NetworkOfflineOverlay.vue'
import LikeReceivedToast from './LikeReceivedToast.vue'
import MatchReceivedToast from './MatchReceivedToast.vue'
import MessageReceivedToast from './MessageReceivedToast.vue'
import IncomingCallToast from '@/features/videocall/components/IncomingCallToast.vue'

import { useI18n } from 'vue-i18n'
import { useCallStore } from '@/features/videocall/stores/callStore'
import type { OutageCause } from '@/lib/connectivity'

const toast = useToast()
const { t } = useI18n()
const callStore = useCallStore()

// Which outage overlay to show: ours (`api`) or the user's connection (`network`)
const outageCause = ref<OutageCause | null>(null)

function toastId() {
  return new Date().getUTCMilliseconds()
}

function handleMessageReceived(message: MessageDTO) {
  messageSound.currentTime = 0
  messageSound.play().catch(() => {})
  toast(
    {
      component: MessageReceivedToast,
      props: {
        toastId: toastId(),
        message: message,
      },
    },
    {
      onClick: (closeToast) => {
        router.push({
          name: 'Conversation',
          params: { conversationId: message.conversationId },
        })
        closeToast()
      },
    }
  )
}

function handleLikeReceived() {
  toast(
    {
      component: LikeReceivedToast,
      props: {
        toastId: toastId(),
      },
    },
    {
      onClick: (closeToast) => {
        closeToast()
      },
    }
  )
}

function handleMatchReceived({ profile }: { profile: ProfileSummary }) {
  toast(
    {
      component: MatchReceivedToast,
      props: {
        toastId: toastId(),
        profile,
      },
    },
    {
      onClick: (closeToast) => {
        router.push({
          name: 'PublicProfile',
          params: { profileId: profile.id },
        })
        closeToast()
      },
    }
  )
}

function handleIncomingCall(payload: {
  conversationId: string
  roomName: string
  caller: { id: string; publicName: string }
}) {
  callStore.handleIncomingCall(payload)
  const id = toastId()
  toast(
    {
      component: IncomingCallToast,
      props: {
        toastId: id,
        callerName: payload.caller.publicName,
      },
    },
    {
      id,
      timeout: 30000,
      closeOnClick: false,
    }
  )
}

function handleApiOffline({ cause }: { cause: OutageCause }) {
  outageCause.value = cause
}

function handleApiOnline() {
  outageCause.value = null
}

function handleRateLimit() {
  toast.error(t('uicomponents.error.rate_limit'), { id: 'api-rate-limit' })
}

onMounted(() => {
  bus.on('notification:new_message', handleMessageReceived)
  bus.on('ws:new_like', handleLikeReceived)
  bus.on('ws:new_match', handleMatchReceived)
  bus.on('ws:incoming_call', handleIncomingCall)
  bus.on('api:offline', handleApiOffline)
  bus.on('api:online', handleApiOnline)
  bus.on('api:rate_limit', handleRateLimit)
})

onUnmounted(() => {
  bus.off('notification:new_message', handleMessageReceived)
  bus.off('ws:new_like', handleLikeReceived)
  bus.off('ws:new_match', handleMatchReceived)
  bus.off('ws:incoming_call', handleIncomingCall)
  bus.off('api:offline', handleApiOffline)
  bus.off('api:online', handleApiOnline)
  bus.off('api:rate_limit', handleRateLimit)
})
</script>

<template>
  <slot> </slot>

  <ApiErrorOverlay
    :show="outageCause === 'api'"
    class="api-offline-overlay"
  />
  <NetworkOfflineOverlay
    :show="outageCause === 'network'"
    class="network-offline-overlay"
  />
</template>
<style scoped></style>
