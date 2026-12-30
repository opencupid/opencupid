<script setup lang="ts">
import { BButton, BFormCheckbox, BPopover } from 'bootstrap-vue-next'
import { useI18n } from '@/lib/i18n'
import { USER_CONTENT_KINDS, type UserContentKind } from '@shared/maps'

import IconLayer from '@/assets/icons/interface/layer.svg'
import { CONTENT_KIND_DISPLAY } from '../utils/contentKinds'

const { t } = useI18n()

const model = defineModel<UserContentKind[]>({ required: true })

function toggle(kind: UserContentKind) {
  const current = model.value
  model.value = current.includes(kind) ? current.filter((k) => k !== kind) : [...current, kind]
}

// The only-selected layer can't be deselected: backend rejects empty
// `kinds`. Disabling the checkbox makes the rule visible (greyed-out)
// instead of swallowing clicks silently.
function isLocked(kind: UserContentKind) {
  return model.value.length === 1 && model.value[0] === kind
}
</script>

<template>
  <div class="map-layer-control">
    <!-- Teleported: the map's stacking context would put it under the search bar. -->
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
          <span>{{ t('map.layer_control.aria_label') }}</span>
          <BButton
            :variant="null"
            size="sm"
            class="btn-close"
            :aria-label="t('uicomponents.close_button_title')"
            @click="hide()"
          />
        </div>
      </template>
      <template #target="{ visible }">
        <button
          type="button"
          class="tool-panel-cell"
          :aria-expanded="visible"
          :aria-label="t('map.layer_control.aria_label')"
        >
          <IconLayer class="svg-icon" />
        </button>
      </template>
      <BRow
        cols="2"
        class="g-2 py-2 px-1 layer-control-grid popover-tiles"
      >
        <BCol
          v-for="kind in USER_CONTENT_KINDS"
          :key="kind"
          class="text-center"
        >
          <BFormCheckbox
            button
            :button-variant="
              model.includes(kind)
                ? `outline-${CONTENT_KIND_DISPLAY[kind].color}`
                : 'outline-secondary'
            "
            size="lg"
            :model-value="model.includes(kind)"
            :disabled="isLocked(kind)"
            @update:model-value="toggle(kind)"
          >
            <component
              :is="CONTENT_KIND_DISPLAY[kind].icon"
              class="svg-icon-lg"
            />
            <div class="popover-tile-label mt-1">{{ t(CONTENT_KIND_DISPLAY[kind].label) }}</div>
          </BFormCheckbox>
        </BCol>
      </BRow>
    </BPopover>
  </div>
</template>

<style scoped lang="scss">
.map-layer-control {
  user-select: none;
}
.layer-control-grid {
  width: 100%;
  margin: 0;
}
</style>
