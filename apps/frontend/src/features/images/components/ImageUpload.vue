<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { detectMobile } from '@/lib/mobile-detect'

import UploadButton from './UploadButton.vue'
import AvatarUploadIcon from '@/assets/icons/files/avatar-upload.svg'
import IconPhoto from '@/assets/icons/interface/photo.svg'
import type { GalleryStore } from '@/features/images/stores/galleryStore'

const props = withDefaults(
  defineProps<{
    store: GalleryStore
    preview?: boolean
    buttonTitle?: string
    buttonClass?: string
  }>(),
  // Callers that don't style the button get one that fills its container.
  { preview: true, buttonClass: 'w-100 h-100' }
)
const imageStore = props.store
const { t } = useI18n()

// Upload state
const selectedFile = ref<File | null>(null)
const previewUrl = ref<string | null>(null)
const captionText = ref<string>('')
const isRestricted = ref(false)

const isLoading = ref(false)
const error = ref<string | null>(null)
const uploadButtonKey = ref(0)
const retryFileInput = ref<HTMLInputElement | null>(null)

// Detect device type
const isMobile = computed(() => detectMobile())

// Modal state
type ModalState = 'closed' | 'chooser' | 'preview'
const modalState = ref<ModalState>('closed')

const showModal = ref(false)

const openModal = () => {
  modalState.value = isMobile.value ? 'chooser' : 'preview'
  showModal.value = true
}

const closeModal = () => {
  showModal.value = false
}

const handleUpload = async () => {
  if (!selectedFile.value) return
  isLoading.value = true
  error.value = null

  const res = await imageStore.upload(selectedFile.value, captionText.value, {
    isRestricted: isRestricted.value,
  })
  if (!res.success) {
    const code = res.message ?? 'unknown'
    const key = `profiles.image_upload.errors.${code}`
    error.value = t(key, t('profiles.image_upload.errors.unknown'))
    isLoading.value = false
    return
  }
  isLoading.value = false
  selectedFile.value = null
  previewUrl.value = null
  // Remount UploadButton so its file input is cleared — required for the
  // no-preview flow (modal never opens, so onModalHidden won't fire) and so
  // re-picking the same file fires @change again.
  uploadButtonKey.value++
  closeModal()
}

const handleFileChange = (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  selectedFile.value = file
  error.value = null

  if (!file) {
    previewUrl.value = null
    return
  }

  if (!props.preview) {
    handleUpload()
    return
  }

  const reader = new FileReader()
  reader.onload = () => {
    previewUrl.value = typeof reader.result === 'string' ? reader.result : null
    modalState.value = 'preview'
    showModal.value = true
  }
  reader.readAsDataURL(file)
}

const backFromPreview = () => {
  if (isMobile.value) {
    modalState.value = 'chooser'
  } else {
    closeModal()
  }
}

function onModalHidden() {
  modalState.value = 'closed'
  selectedFile.value = null
  previewUrl.value = null
  captionText.value = ''
  isRestricted.value = false
  error.value = null
  isLoading.value = false
  uploadButtonKey.value++
}
</script>

<template>
  <div class="image-upload h-100 d-flex align-items-center position-relative">
    <BButton
      v-if="isMobile"
      variant="secondary"
      :class="[buttonClass, { 'is-uploading': isLoading }]"
      :title="buttonTitle"
      :disabled="isLoading"
      @click="openModal"
      @touchend="openModal"
    >
      <slot name="button">
        <AvatarUploadIcon class="svg-icon" />
      </slot>
    </BButton>
    <UploadButton
      v-else
      :key="uploadButtonKey"
      :class="[buttonClass, { 'is-uploading': isLoading }]"
      :aria-disabled="isLoading"
      :button-title="buttonTitle"
      @file:change="handleFileChange"
    >
      <template #button>
        <slot name="button">
          <AvatarUploadIcon class="svg-icon" />
        </slot>
      </template>
    </UploadButton>
    <BSpinner
      v-if="isLoading && !showModal"
      data-testid="image-upload-spinner"
      class="upload-spinner"
      variant="primary"
      type="grow"
      small
    />

    <div
      v-if="error"
      class="text-danger mt-2"
    >
      {{ error }}
    </div>
  </div>

  <BModal
    v-model="showModal"
    centered
    button-size="sm"
    size="lg"
    :focus="false"
    :no-close-on-backdrop="true"
    :no-footer="true"
    :cancel-title="t('profiles.image_upload.nevermind')"
    body-class="d-flex flex-column align-items-center justify-content-center"
    initial-animation
    fullscreen="md"
    :title="t('profiles.image_upload.title')"
    @hidden="onModalHidden"
  >
    <!-- Preview Modal -->
    <div
      v-show="modalState === 'preview'"
      class="preview-container w-100"
    >
      <div
        v-if="error"
        class="alert alert-danger mb-3"
      >
        {{ error }}
      </div>
      <div
        v-if="previewUrl && !error"
        class="mb-3 preview-image-wrapper"
      >
        <BOverlay
          spinner-type="grow"
          spinner-variant="primary"
          :show="isLoading"
        >
          <div
            class="h-100 overflow-hidden"
            v-show="modalState === 'preview'"
          >
            <img
              :src="previewUrl"
              alt="Preview"
              class="preview-image"
            />
          </div>
        </BOverlay>
      </div>

      <div
        v-if="imageStore.restriction && !error"
        class="mb-3 restrict-option"
      >
        <BFormCheckbox
          v-model="isRestricted"
          data-testid="image-upload-restrict"
          :disabled="isLoading"
        >
          {{ t(imageStore.restriction.labelKey) }}
        </BFormCheckbox>
        <div class="form-text">
          {{ t(imageStore.restriction.hintKey) }}
        </div>
      </div>

      <div class="mb-3 justify-content-center d-flex flex-column gap-2 align-items-center">
        <input
          v-if="error"
          ref="retryFileInput"
          type="file"
          accept=".jpg,.jpeg,.png"
          class="d-none"
          @change="handleFileChange"
        />
        <BButton
          v-if="error"
          variant="primary"
          size="lg"
          @click.prevent="retryFileInput?.click()"
        >
          {{ t('profiles.image_upload.try_another') }}
        </BButton>
        <BButton
          v-else
          variant="primary"
          size="lg"
          @click.prevent="handleUpload"
          :label="t('profiles.image_upload.looks_good')"
          :disabled="isLoading"
        >
          {{ t('profiles.image_upload.looks_good') }}
        </BButton>
        <BButton
          variant="link-secondary"
          @click.prevent="backFromPreview"
          class="link-secondary"
          :disabled="isLoading"
          size="sm"
        >
          {{ t('profiles.image_upload.nevermind') }}
        </BButton>
      </div>
    </div>

    <!-- Mobile: Capture Chooser -->
    <div
      v-show="modalState === 'chooser'"
      class="position-relative"
    >
      <BSpinner
        v-if="isLoading"
        data-testid="image-upload-chooser-spinner"
        class="upload-spinner"
        variant="primary"
        type="grow"
      />
      <div
        class="d-flex flex-column align-items-center h-100 justify-content-center"
        :class="{ 'is-uploading': isLoading }"
        :aria-disabled="isLoading"
      >
        <div class="mx-auto col-6 d-flex flex-column align-items-center">
          <div class="mb-3 d-flex flex-column align-items-center">
            <UploadButton
              @file:change="handleFileChange"
              :key="'capture-none'"
              class="w-100"
            >
              <template #button>
                <IconPhoto class="svg-icon" />
              </template>
            </UploadButton>
            <div class="mt-0 form-text text-mute text-center">
              {{ t('profiles.image_upload.add_from_phone') }}
            </div>
          </div>
          <div class="mb-4 d-flex flex-column align-items-center">
            <UploadButton
              @file:change="handleFileChange"
              capture="user"
              :key="'capture-user'"
              class="w-100"
            />
            <div class="form-text text-muted text-center">
              {{ t('profiles.image_upload.take_photo') }}
            </div>
          </div>
          <div>
            <BButton
              variant="link-secondary"
              @click.prevent="closeModal"
              class="link-secondary"
              :disabled="isLoading"
              size="sm"
            >
              {{ t('profiles.image_upload.nevermind') }}
            </BButton>
          </div>
        </div>
      </div>
    </div>
  </BModal>
</template>

<style scoped lang="scss">
.is-uploading {
  opacity: 0.4;
  pointer-events: none;
  transition: opacity 0.2s ease-in-out;
}

.upload-spinner {
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  z-index: 1;
  pointer-events: none;
}

img {
  object-fit: cover;
}
.form-text {
  line-height: 1.125;
}

.preview-container {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.preview-image-wrapper {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.restrict-option {
  max-width: 32rem;
  margin-inline: auto;
}

.preview-image {
  object-fit: contain;
  max-width: 100%;
  max-height: 60vh;
  display: block;
  margin: 0 auto;
}
</style>
