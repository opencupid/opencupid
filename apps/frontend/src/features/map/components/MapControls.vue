<script setup lang="ts">
const emit = defineEmits<{
  (e: 'zoom:in'): void
  (e: 'zoom:out'): void
}>()
</script>

<template>
  <div class="map-controls tool-panel d-flex flex-column">
    <!-- Further map tools, above the zoom buttons. -->
    <slot />
    <button
      type="button"
      class="tool-panel-cell map-control-btn map-control-zoom-in"
      @click="emit('zoom:in')"
    >
      +
    </button>
    <button
      type="button"
      class="tool-panel-cell map-control-btn map-control-zoom-out"
      @click="emit('zoom:out')"
    >
      −
    </button>
  </div>
</template>

<style scoped lang="scss">
.map-controls :deep(button.tool-panel-cell) {
  color: var(--bs-secondary-color);

  &:hover {
    color: var(--bs-body-color);
  }
}

.map-control-btn {
  font-size: 1.5rem;
  line-height: 1;
}
</style>
