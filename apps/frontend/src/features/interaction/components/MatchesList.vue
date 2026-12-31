<script setup lang="ts">
import { computed, watch } from 'vue'
import { useDocumentVisibility } from '@vueuse/core'
import { type InteractionEdge } from '@zod/interaction/interaction.dto'
import ProfileThumbnail from '@/features/images/components/ProfileThumbnail.vue'
import { useInteractionsViewModel } from '../composables/useInteractionsViewModel'

const props = defineProps<{ edges: InteractionEdge[] }>()
defineEmits<{
  (e: 'select:profile', profileId: string): void
}>()

const profiles = computed(() =>
  props.edges.filter((edge) => edge.isNew).map((edge) => edge.profile)
)

const { markMatchesSeen } = useInteractionsViewModel()

// The listed matches stop notifying once the viewer had them on screen.
const visibility = useDocumentVisibility()
watch(
  [profiles, visibility],
  () => {
    if (visibility.value === 'visible' && profiles.value.length > 0) markMatchesSeen()
  },
  { immediate: true }
)
</script>

<template>
  <BListGroup>
    <BListGroupItem
      v-for="profile in profiles"
      :key="profile.id"
      variant="light"
      class="dating d-flex align-items-center mb-3 p-2 border-0 rounded-3 shadow cursor-pointer user-select-none"
      @click="$emit('select:profile', profile.id)"
    >
      <div class="mx-2 mt-2 flex-shrink-0">
        <ProfileThumbnail :profile="profile" />
      </div>
      <div class="text-truncate fw-bold">{{ profile.publicName }}</div>
    </BListGroupItem>
  </BListGroup>
</template>
