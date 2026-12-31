<script setup lang="ts">
// Shown in place of the message list while a conversation has no messages:
// what the two members already share — a match or a smile — and the
// partner's interests and languages, as something to start talking about. Outside a match
// the first message waits for a reply before more can be sent (a match opens
// the conversation as accepted), so the starter explains that limit.
import { computed } from 'vue'

import type { InteractionContext } from '@zod/interaction/interactionContext.dto'
import type { OwnerProfile, PublicProfile } from '@zod/profile/profile.dto'

import MatchPair from '@/features/interaction/components/MatchPair.vue'
import RevealedLikeCard from '@/features/interaction/components/RevealedLikeCard.vue'
import TagList from '@/features/shared/profiledisplay/TagList.vue'
import LanguageList from '@/features/shared/profiledisplay/LanguageList.vue'

const props = defineProps<{
  partner: PublicProfile
  viewer: OwnerProfile | null
  context: InteractionContext | undefined
}>()

// The partner's languages tell nothing new to a viewer who speaks a single
// language the partner also speaks: there's only one language to write in.
const showLanguages = computed(() => {
  const viewerLanguages = props.viewer?.languages ?? []
  const onlySharedLanguage =
    viewerLanguages.length === 1 && props.partner.languages.includes(viewerLanguages[0]!)
  return props.partner.languages.length > 0 && !onlySharedLanguage
})
</script>

<template>
  <div
    class="conversation-starter h-100 overflow-auto d-flex flex-column align-items-center gap-5 px-3 py-5"
  >
    <div
      v-if="context?.stage === 'match' && viewer"
      data-testid="starter-match"
      class="d-flex flex-column align-items-center gap-3"
    >
      <MatchPair
        :left="viewer"
        :right="partner"
      />
      <div class="text-dating text-center">
        {{ $t('interactions.you_smiled_at_each_other', { name: partner.publicName }) }}
      </div>
    </div>
    <div
      v-else-if="context?.stage === 'smiled' || context?.stage === 'smiledAtMe'"
      data-testid="starter-like"
      class="d-flex flex-column align-items-center gap-2"
    >
      <div class="like-card dating p-2">
        <RevealedLikeCard :profile="partner" />
      </div>
      <div class="text-dating text-center">
        {{
          context.stage === 'smiled'
            ? $t('interactions.you_smiled_at', { name: partner.publicName })
            : $t('interactions.name_smiled_at_you', { name: partner.publicName })
        }}
      </div>
    </div>

    <div
      v-if="partner.tags.length || showLanguages"
      class="w-100 d-flex flex-column align-items-center gap-3 text-center"
    >
      <div
        v-if="partner.tags.length"
        data-testid="starter-tags"
      >
        <h6 class="mb-3">
          {{ $t('messaging.partner_interests', { name: partner.publicName }) }}
        </h6>
        <TagList
          class="justify-content-center row-gap-2"
          :tags="partner.tags"
        />
      </div>
      <div
        v-if="showLanguages"
        data-testid="starter-languages"
        class="d-flex flex-wrap justify-content-center align-items-center row-gap-2"
      >
        <span class="small text-muted me-2">{{ $t('messaging.partner_languages') }}</span>
        <LanguageList :languages="partner.languages" />
      </div>
    </div>

    <p
      v-if="context?.stage !== 'match'"
      data-testid="starter-first-message"
      class="text-muted text-center small mb-0"
    >
      {{ $t('messaging.first_message_rule', { name: partner.publicName }) }}
    </p>
  </div>
</template>

<style scoped>
.like-card {
  width: 6rem;
  border-radius: var(--bs-border-radius-lg);
}
</style>
