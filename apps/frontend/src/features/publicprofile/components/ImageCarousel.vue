<script setup lang="ts">
import { shallowRef, computed, watch } from 'vue'

import { Carousel, Slide, Navigation, Pagination } from 'vue3-carousel'
import 'vue3-carousel/dist/carousel.css'

import type { OwnerImage, PublicImage } from '@zod/image/image.dto'
import ChevronLeftIcon from '@/assets/icons/arrows/arrow-single-left.svg'
import ChevronRightIcon from '@/assets/icons/arrows/arrow-single-right.svg'
import BlurhashImage from '@/features/images/components/BlurhashImage.vue'
import FullscreenImageModal from '@/features/images/components/FullscreenImageModal.vue'

const props = withDefaults(
  defineProps<{
    images: ReadonlyArray<OwnerImage | PublicImage>
    /**
     * `swipe`: drag to change the photo, tap for the full-screen view.
     * `tap`: tap the left or right half to change the photo, for places where
     * a sideways drag means something else. No full-screen view.
     */
    photoNavigation?: 'swipe' | 'tap'
  }>(),
  { photoNavigation: 'swipe' }
)

const rootEl = shallowRef<HTMLElement | null>(null)
const showFullscreen = shallowRef(false)
const inlineSlide = shallowRef(0)

const isTap = computed(() => props.photoNavigation === 'tap')

const handleImageClick = (event: MouseEvent) => {
  if (isTap.value) showNeighbour(event.clientX)
  else showFullscreen.value = true
}

function showNeighbour(clientX: number) {
  const { left, width } = rootEl.value!.getBoundingClientRect()
  const step = clientX < left + width / 2 ? -1 : 1
  const count = props.images.length
  inlineSlide.value = (inlineSlide.value + step + count) % count
}

const carouselProps = computed(
  () =>
    ({
      itemsToShow: 1,
      snapAlign: 'start',
      mouseDrag: false,
      touchDrag: !isTap.value,
      wrapAround: true,
      mouseWheel: false,
    }) as const
)

const shouldShowNavButtons = computed(() => props.images.length > 1)

watch(
  () => props.images,
  () => {
    inlineSlide.value = 0
  }
)
</script>

<template>
  <div
    ref="rootEl"
    class="image-carousel h-100"
  >
    <Carousel
      v-model="inlineSlide"
      v-show="!showFullscreen"
      v-bind="carouselProps"
      class="h-100"
    >
      <Slide
        v-for="img in props.images"
        :key="img.position"
        @click="handleImageClick"
      >
        <div class="ratio ratio-4x3">
          <BlurhashImage
            :image="img"
            variant="profile"
            imgClass="fitted-image"
          />
        </div>
      </Slide>

      <template #addons>
        <Navigation v-if="shouldShowNavButtons">
          <template #prev>
            <ChevronLeftIcon class="carousel-nav-icon" />
          </template>
          <template #next>
            <ChevronRightIcon class="carousel-nav-icon" />
          </template>
        </Navigation>
      </template>
    </Carousel>

    <div
      v-if="isTap && shouldShowNavButtons"
      class="photo-marks"
      aria-hidden="true"
    >
      <span
        v-for="(img, index) in props.images"
        :key="img.position"
        class="photo-mark"
        :class="{ active: index === inlineSlide }"
      />
    </div>

    <FullscreenImageModal
      v-if="!isTap"
      v-model="showFullscreen"
      :teleport-disabled="true"
    >
      <Carousel
        v-model="inlineSlide"
        v-bind="carouselProps"
        class="w-100 h-100"
      >
        <Slide
          v-for="img in props.images"
          :key="img.position"
          class="bg-black"
          @click="showFullscreen = false"
        >
          <BlurhashImage
            :image="img"
            variant="full"
            imgClass="fitted-image"
          />
        </Slide>

        <template #addons>
          <Navigation v-if="shouldShowNavButtons">
            <template #prev>
              <ChevronLeftIcon class="carousel-nav-icon" />
            </template>
            <template #next>
              <ChevronRightIcon class="carousel-nav-icon" />
            </template>
          </Navigation>
          <Pagination />
        </template>
      </Carousel>
    </FullscreenImageModal>
  </div>
</template>

<style lang="scss">
.modal.fullscreen-image-modal {
  .carousel__slide {
    height: 100%;
  }

  .carousel__track {
    height: 100%;
  }
}

.image-carousel {
  position: relative;
  animation: carousel-fade-in 0.3s ease-out;

  .carousel__track {
    height: 100%;
  }

  .carousel__slide {
    height: 100%;
  }

  .fitted-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
  }

  .photo-marks {
    position: absolute;
    inset: 0.5rem 0.5rem auto;
    z-index: 2;
    display: flex;
    gap: 0.25rem;
    pointer-events: none;
  }

  .photo-mark {
    flex: 1;
    height: 0.25rem;
    border-radius: 0.125rem;
    background-color: rgba(255, 255, 255, 0.45);
    box-shadow: 0 0 2px rgba(0, 0, 0, 0.5);

    &.active {
      background-color: #fff;
    }
  }
}

.image-carousel,
.modal.fullscreen-image-modal {
  .carousel__prev,
  .carousel__next {
    background-color: rgba(0, 0, 0, 0.5);
    border-radius: 50%;
    width: 2rem;
    height: 2rem;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    padding: 0;
  }

  .carousel-nav-icon {
    width: 1rem;
    height: 1rem;
    fill: white;
    color: white;
  }
}

@keyframes carousel-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
