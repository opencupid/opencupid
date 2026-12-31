<script setup lang="ts">
import type { InboxItem } from '@zod/interaction/interaction.dto'
import ProfileThumbnail from '@/features/images/components/ProfileThumbnail.vue'

defineProps<{ items: InboxItem[] }>()
defineEmits<{
  (e: 'select:profile', profileId: string): void
}>()
</script>

<template>
  <BListGroup>
    <template
      v-for="{ id, profile } in items"
      :key="id"
    >
      <BListGroupItem
        v-if="profile"
        variant="light"
        class="dating d-flex align-items-center mb-3 p-2 border-0 rounded-3 shadow cursor-pointer user-select-none"
        @click="$emit('select:profile', profile.id)"
      >
        <div class="mx-2 mt-2 flex-shrink-0">
          <ProfileThumbnail :profile="profile" />
        </div>
        <div class="text-truncate fw-bold">{{ profile.publicName }}</div>
      </BListGroupItem>
    </template>
  </BListGroup>
</template>
