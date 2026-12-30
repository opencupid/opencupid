<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import type { GenderType } from '@zod/generated/inputTypeSchemas/GenderSchema'
import AnonymousProfileChip from './AnonymousProfileChip.vue'
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'

const { datingPrefs } = storeToRefs(useOwnerProfileStore())

const likerGender = computed<GenderType | undefined>(() => {
  const prefs = datingPrefs.value.prefGender ?? []
  if (prefs.includes('male')) return 'male'
  if (prefs.includes('female')) return 'female'
  return undefined
})
</script>

<template>
  <BTooltip
    hover
    noninteractive
    placement="bottom"
    teleport-to="body"
  >
    <template #target="{ hide }">
      <RouterLink
        :to="{ name: 'MatchQueue' }"
        class="d-block h-100 text-decoration-none"
        :aria-label="$t('matches.anonymous_like_hint_cta')"
        @click="hide()"
      >
        <AnonymousProfileChip :gender="likerGender" />
      </RouterLink>
    </template>
    {{ $t('matches.anonymous_like_hint_cta') }}
  </BTooltip>
</template>
