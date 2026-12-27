<script setup lang="ts">
import { ref } from 'vue'
import IconQuestion from '@/assets/icons/interface/question.svg'
import MatchPreview from '@/features/onboarding/components/MatchPreview.vue'

const show = ref(false)

// The tooltip stacks above the modal, so it must not linger while the pointer rests on the button.
function openHelp(hideTooltip: () => void) {
  hideTooltip()
  show.value = true
}
</script>

<template>
  <BTooltip
    placement="top"
    hover
    noninteractive
  >
    <template #target="{ hide }">
      <BButton
        variant="link"
        class="link-secondary ps-0 pe-2"
        :aria-label="$t('profiles.forms.dating_mode_help')"
        @click="openHelp(hide)"
      >
        <IconQuestion class="svg-icon" />
      </BButton>
    </template>
    <!-- What is this? -->
    {{ $t('profiles.forms.dating_mode_help') }}
  </BTooltip>

  <!-- Lazy: MatchPreview fetches potential matches when mounted. -->
  <BModal
    v-model="show"
    :title="$t('profiles.forms.dating_mode')"
    centered
    lazy
    no-footer
    :focus="false"
  >
    <MatchPreview />
  </BModal>
</template>
