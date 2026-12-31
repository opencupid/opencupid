<script setup lang="ts">
import { ref } from 'vue'
import type { Map as LMap } from 'leaflet'
import 'leaflet/dist/leaflet.css'

import MapControls from './MapControls.vue'

import type { BoundsWithZoom } from '../types/map.types'
import { useMapController, type MapProps } from '../composables/useMapController'

const props = withDefaults(defineProps<MapProps>(), {
  clusters: () => [],
  controlsBottomInset: 0,
})

const emit = defineEmits<{
  (e: 'item:select', id: string): void
  (e: 'map:ready', map: LMap): void
  (e: 'bounds:changed', payload: BoundsWithZoom): void
  (e: 'cluster:max-zoom'): void
}>()

const mapEl = ref<HTMLDivElement | null>(null)

const { popupItem, popupFullData, popupTarget, zoomIn, zoomOut, focusItem, restoreZoom } =
  useMapController(mapEl, props, emit)

defineExpose({ focusItem, restoreZoom })
</script>

<template>
  <div
    class="osm-poi-map-wrapper"
    :style="{ '--map-controls-bottom-inset': `${controlsBottomInset}px` }"
  >
    <div
      ref="mapEl"
      class="osm-poi-map"
    />

    <MapControls
      class="osm-poi-map-controls"
      @zoom:in="zoomIn"
      @zoom:out="zoomOut"
    >
      <slot name="tools" />
    </MapControls>

    <!--
      All content kinds and profiles fetch their full detail DTO before
      rendering the popup, so we wait on popupFullData for every kind.
    -->
    <Teleport
      v-if="popupResolver && popupTarget && popupItem && popupFullData"
      :to="popupTarget"
    >
      <component
        :is="popupResolver(popupItem)"
        :item="popupFullData"
      />
    </Teleport>
  </div>
</template>

<style scoped>
.osm-poi-map-wrapper {
  position: relative;
  height: 100%;
  width: 100%;
}

.osm-poi-map {
  height: 100%;
  width: 100%;
}

/* Above the tiles and markers (Leaflet panes go up to 700), below the popup. */
.osm-poi-map-controls {
  position: absolute;
  right: 0.75rem;
  bottom: calc(var(--map-controls-bottom-inset) + 0.75rem);
  z-index: 1000;
  transition: bottom 200ms ease;
}

@media (max-width: 767.98px) {
  .osm-poi-map-controls {
    right: 0;
  }
}

/* Cluster badge */
:deep(.poi-cluster-icon) {
  background: transparent;
  border: none;
}

:deep(.poi-cluster-badge) {
  border-radius: 50%;
  background: #3a86ff;
  color: white;
  font-size: 14px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2px solid rgba(255, 255, 255, 0.9);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
}

/* Remove default Leaflet icon images spacing */
:deep(.leaflet-div-icon) {
  background: transparent;
  border: none;
}

:deep(.poi-cluster-icon) {
  z-index: 5000; /* above regular markers but below hovered avatar icons */
}

/* Avatar marker hover feedback */
:deep(.poi-avatar-icon img) {
  transition:
    transform 0.7s cubic-bezier(0.34, 1.56, 0.64, 1),
    border-color 0.15s ease;
}

:deep(.poi-avatar-icon) {
  transition: z-index 0s 250ms;
}

:deep(.poi-avatar-icon:hover) {
  z-index: 10000 !important;
  transition: z-index 0s 0s;
}

:deep(.poi-avatar-icon:hover img) {
  transform: scale(1.3);
  border-color: #3a86ff;
}

/* Marker emphasised from the browse grid (card hover) */
:deep(.leaflet-marker-icon.poi-emphasized) {
  z-index: 10000 !important;
}

:deep(.leaflet-marker-icon.poi-emphasized img) {
  transform: scale(1.3);
  border-color: var(--bs-primary);
}

/* "Show on map" from the browse grid: a ring that pulses three times */
:deep(.leaflet-marker-icon.poi-pulse) {
  z-index: 10000 !important;
}

:deep(.leaflet-marker-icon.poi-pulse)::after {
  content: '';
  position: absolute;
  inset: -6px;
  border-radius: 50%;
  border: 3px solid var(--bs-primary);
  pointer-events: none;
  animation: poi-pulse-ring 1s ease-out 3;
}

/* Dark map: the primary-coloured ring is barely visible, use a light one */
[data-bs-theme='dark'] .leaflet-container :deep(.leaflet-marker-icon.poi-pulse)::after {
  border-color: #fff;
}

@keyframes poi-pulse-ring {
  from {
    transform: scale(1);
    opacity: 1;
  }
  to {
    transform: scale(1.8);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  :deep(.leaflet-marker-icon.poi-pulse)::after {
    animation: none;
  }
}

:deep(.item-popup-highlighted .leaflet-popup-content-wrapper) {
  /* TODO remove hardcoded color - replace with semantic value */
  box-shadow: 0 3px 13px rgba(217, 83, 79, 0.9);
}

:deep(.item-popup-highlighted .leaflet-popup-tip) {
  /* TODO remove hardcoded color - replace with semantic value */
  box-shadow: 0 3px 14px rgba(217, 83, 79, 0.3);
}

:deep(.leaflet-popup-pane) {
  /* Lift above .poi-avatar-icon:hover (10000) so an open popup is never
     occluded by hovered or adjacent markers. */
  z-index: 10001;
}

:deep(.leaflet-popup) {
  width: 15rem !important;
  /* offset to top of marker to eliminate hover flashes */
  margin-bottom: 45px;
}

:deep(.item-popup) {
  animation: popup-fade-in 0.15s ease-in-out 200ms both;
}

:deep(.item-popup-post .leaflet-popup-tip) {
  background: var(--postit-bg);
}

:deep(.item-popup-event .leaflet-popup-tip) {
  background: var(--bs-body-bg);
}

@keyframes popup-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

:deep(.leaflet-popup-content-wrapper) {
  padding: 0;
  border-radius: 0.375rem;
  overflow: visible;
  background: transparent;
  box-shadow: 0 3px 14px rgba(0, 0, 0, 0.5);
  border: 1px solid transparent;
  transition:
    box-shadow 1.2s cubic-bezier(0.34, 1.56, 0.64, 1),
    border-color 0.15s ease;
}

:deep(.leaflet-popup-content-wrapper:hover) {
  box-shadow: 0 3px 18px rgba(0, 0, 0, 0.7);
  border: 1px solid white;
}

:deep(.leaflet-popup-close-button) {
  width: 24px !important;
  height: 24px !important;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.7) !important;
  color: white !important;
  border-radius: 50%;
  font-size: 16px;
  line-height: 1;
  top: -10px !important;
  right: -10px !important;
  padding: 0 !important;
  z-index: 1;
  position: absolute;
  text-decoration: none;
}

:deep(.leaflet-popup-close-button:hover) {
  background: rgba(0, 0, 0, 0.9) !important;
  color: white !important;
}

:deep(.leaflet-popup-content) {
  margin: 0;
  line-height: 1.3;
  min-height: 1px;
  border-radius: 0.375rem;
  overflow: hidden;
}

/* Override Bootstrap's card hover lift inside map popups */
:deep(.leaflet-popup .card.cursor-pointer:hover),
:deep(.leaflet-popup .card[role='button']:hover) {
  box-shadow: none;
  transform: none;
}

:deep(.leaflet-control-attribution) {
  opacity: 0.4;
  pointer-events: none;
}

@media (max-width: 767.98px) {
  :deep(.leaflet-control-attribution) {
    display: none;
  }
}

/* Shown behind tiles while they load; Leaflet's default is a light grey. */
[data-bs-theme='dark'] .leaflet-container {
  background: var(--bs-secondary-bg);
}
</style>
