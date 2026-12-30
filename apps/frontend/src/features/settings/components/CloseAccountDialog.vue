<script setup lang="ts">
import { ref } from 'vue'

const show = defineModel<boolean>()

const emit = defineEmits<{
  (e: 'confirm'): void
}>()

const confirmed = ref(false)

function handleOk() {
  confirmed.value = true
  emit('confirm')
}

function onHidden() {
  show.value = false
  confirmed.value = false
}
</script>

<template>
  <BModal
    size="md"
    fullscreen="sm"
    centered
    button-size="md"
    :show="show"
    :focus="false"
    :title="$t('settings.close_account_dialog_title')"
    :ok-title="$t('settings.close_account_ok_button')"
    :cancel-title="$t('uicomponents.dialog_cancel_button')"
    :no-footer="confirmed"
    ok-variant="danger"
    cancel-variant="link"
    cancel-class="link-secondary"
    header-variant="danger"
    initial-animation
    @ok.prevent="handleOk"
    @cancel="show = false"
    @hidden="onHidden"
  >
    <p aria-live="polite">
      {{
        confirmed
          ? $t('settings.close_account_check_email')
          : $t('settings.close_account_dialog_message')
      }}
    </p>
  </BModal>
</template>
