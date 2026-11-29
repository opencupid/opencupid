<script setup lang="ts">
import { computed, watch } from 'vue'
import {
  useVoiceRecorder,
  WARNING_SECONDS,
  type RecordingError,
} from '@/features/shared/composables/useVoiceRecorder'

import Mic2Icon from '@/assets/icons/interface/mic-2.svg'
import IconDelete from '@/assets/icons/interface/delete.svg'
import IconSend from '@/assets/icons/interface/send.svg'

const props = defineProps<{
  disabled?: boolean
  maxDuration: number
}>()

const emit = defineEmits<{
  (e: 'recording:started'): void
  (e: 'recording:completed', blob: Blob, duration: number): void
  (e: 'recording:maxed', blob: Blob, duration: number): void
  (e: 'recording:cancelled'): void
  (e: 'recording:error', error: RecordingError): void
}>()

const {
  isSupported,
  state,
  duration,
  audioBlob,
  error,
  micNotFound,
  stoppedAtMax,
  startRecording,
  stopRecording,
  cancelRecording,
  reset,
  formatDuration,
} = useVoiceRecorder(props.maxDuration)

const isRecording = computed(() => state.value === 'recording')
// Completed stays on screen until the parent has sent the message and calls reset().
const isActive = computed(() => isRecording.value || state.value === 'completed')

const remaining = computed(() => props.maxDuration - duration.value)
const isEnding = computed(() => isRecording.value && remaining.value <= WARNING_SECONDS)
const progressPercentage = computed(() => Math.min((duration.value / props.maxDuration) * 100, 100))

watch(state, (newState) => {
  if (newState === 'recording') {
    emit('recording:started')
  } else if (newState === 'completed' && audioBlob.value) {
    if (stoppedAtMax.value) {
      emit('recording:maxed', audioBlob.value, duration.value)
    } else {
      emit('recording:completed', audioBlob.value, duration.value)
    }
  } else if (newState === 'error' && error.value) {
    emit('recording:error', error.value)
    // Auto-reset to idle so the button returns to normal
    reset()
  }
})

const handleDiscard = () => {
  cancelRecording()
  emit('recording:cancelled')
}

defineExpose({ reset })
</script>

<template>
  <div
    v-if="isSupported"
    class="voice-recorder"
  >
    <BButton
      v-if="!isActive"
      variant="secondary"
      size="sm"
      class="btn-rounded"
      data-testid="voice-record"
      :disabled="props.disabled || micNotFound"
      :title="$t('messaging.voice.start_recording')"
      @click="startRecording"
    >
      <Mic2Icon class="svg-icon" />
    </BButton>

    <div
      v-else
      class="d-flex align-items-center gap-2 w-100"
      data-testid="voice-recording-bar"
    >
      <BButton
        variant="link"
        class="link-secondary p-1"
        data-testid="voice-discard"
        :disabled="!isRecording"
        :title="$t('messaging.voice.discard')"
        :aria-label="$t('messaging.voice.discard')"
        @click="handleDiscard"
      >
        <IconDelete class="svg-icon" />
      </BButton>

      <span
        class="recording-dot"
        :class="{ paused: !isRecording }"
        aria-hidden="true"
      />
      <span
        class="recording-time"
        :class="{ 'text-danger fw-bold': isEnding }"
        data-testid="voice-timer"
        >{{ isEnding ? formatDuration(remaining) : formatDuration() }}</span
      >
      <BProgress
        :value="progressPercentage"
        variant="danger"
        :max="100"
        height="4px"
        class="recording-progress flex-grow-1"
      />
      <small class="text-muted recording-time">{{ formatDuration(props.maxDuration) }}</small>

      <BButton
        variant="primary"
        size="md"
        class="ms-2"
        data-testid="voice-send"
        :disabled="!isRecording || props.disabled"
        :title="$t('messaging.send_message_button')"
        @click="stopRecording"
      >
        <IconSend
          v-if="isRecording"
          class="svg-icon"
        />
        <BSpinner
          v-else
          small
          data-testid="voice-sending"
        />
        {{ $t('messaging.send_message_button') }}
      </BButton>
    </div>
  </div>
</template>

<style scoped>
.recording-progress {
  border-radius: 2px;
  overflow: hidden;
}

.recording-time {
  font-variant-numeric: tabular-nums;
}

.recording-dot {
  flex-shrink: 0;
  width: 0.65rem;
  height: 0.65rem;
  border-radius: 50%;
  background-color: var(--bs-danger);
  animation: pulse 1.2s ease-in-out infinite;
}

.recording-dot.paused {
  animation: none;
  opacity: 0.4;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.25;
  }
}
</style>
