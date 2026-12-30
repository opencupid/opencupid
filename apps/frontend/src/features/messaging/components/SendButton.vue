<script setup lang="ts">
import { computed } from 'vue'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faArrowTurnDown } from '@fortawesome/free-solid-svg-icons'
import { useLocalStore, type SendMode } from '@/store/localStore'
import IconSend from '@/assets/icons/interface/send.svg'

/** Split button: sends the message, its menu picks how the Enter key behaves. */
defineProps<{
  label?: string
  /** Disables sending only; the menu stays available. */
  disabled: boolean
}>()

const emit = defineEmits<{ send: [] }>()

const localStore = useLocalStore()
const sendMode = computed(() => localStore.getSendMode)

function setSendMode(mode: SendMode) {
  localStore.setSendMode(mode)
}
</script>

<template>
  <BDropdown
    split
    variant="primary"
    placement="bottom-end"
    :split-disabled="disabled"
    :toggle-text="$t('profiles.more_options_button_title')"
    @split-click="emit('send')"
  >
    <template #button-content>
      <!-- Turned a quarter, the arrow is the Enter key's symbol. -->
      <FontAwesomeIcon
        v-if="sendMode === 'enter'"
        :icon="faArrowTurnDown"
        :rotation="90"
      />
      <IconSend
        v-else
        class="svg-icon"
      />
      <span v-if="label">{{ label }}</span>
    </template>
    <BDropdownItem
      @click="setSendMode('enter')"
      :active="sendMode === 'enter'"
    >
      <input
        type="radio"
        class="form-check-input me-2"
        :checked="sendMode === 'enter'"
        disabled
      />
      {{ $t('messaging.send_mode_press_enter') }}
    </BDropdownItem>
    <BDropdownItem
      @click="setSendMode('click')"
      :active="sendMode === 'click'"
    >
      <input
        type="radio"
        class="form-check-input me-2"
        :checked="sendMode === 'click'"
        disabled
      />
      {{ $t('messaging.send_mode_click') }}
    </BDropdownItem>
  </BDropdown>
</template>
