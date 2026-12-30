<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AuthLayout from '@/features/auth/components/AuthLayout.vue'
import IconHeart from '@/assets/icons/interface/heart-filled.svg'
import { useUserStore } from '@/store/userStore'
import { tracker } from '@/lib/umami'
import {
  ACCOUNT_DELETION_COMMENT_MAX_LENGTH,
  type AccountDeletionFeedbackPayload,
} from '@zod/user/user.dto'

const { t } = useI18n()
const userStore = useUserStore()

const reasons = computed<{ value: AccountDeletionFeedbackPayload['reason']; label: string }[]>(
  () => [
    { value: 'technical_issue', label: t('account_deleted.reason_technical_issue') },
    { value: 'not_a_good_fit', label: t('account_deleted.reason_not_a_good_fit') },
    { value: 'bad_experience', label: t('account_deleted.reason_bad_experience') },
    { value: 'other', label: t('account_deleted.reason_other') },
  ]
)

const selected = ref<AccountDeletionFeedbackPayload['reason'] | null>(null)
const comment = ref('')
const submitting = ref(false)
const submitted = ref(false)
const failed = ref(false)
// Stored answer that can still take an optional comment.
const answerId = ref<string | null>(null)

const commentPlaceholder = computed(() =>
  selected.value === 'technical_issue'
    ? t('account_deleted.comment_technical_issue')
    : t('account_deleted.comment_label')
)

// Every choice but "other" submits as soon as it is picked.
watch(selected, (reason) => {
  if (reason && reason !== 'other') submit({ reason })
})

async function submit(payload: AccountDeletionFeedbackPayload) {
  submitting.value = true
  failed.value = false
  const res = await userStore.submitAccountDeletionFeedback(payload)
  submitting.value = false
  if (res.success) {
    tracker.track('exit-survey-sent', { reason: payload.reason })
    submitted.value = true
    if (payload.reason !== 'other') answerId.value = res.id
    return
  }
  failed.value = true
  // Clear the choice so that picking it again retries.
  if (payload.reason !== 'other') selected.value = null
}

async function submitComment() {
  if (submitting.value || !comment.value.trim()) return
  if (!answerId.value) return submit({ reason: 'other', comment: comment.value })

  submitting.value = true
  failed.value = false
  const res = await userStore.addAccountDeletionFeedbackComment(answerId.value, comment.value)
  submitting.value = false
  if (res.success) answerId.value = null
  else failed.value = true
}
</script>

<template>
  <AuthLayout>
    <div class="py-4 account-deleted-view">
      <p
        v-if="submitted"
        class="fs-5 text-center mb-0"
        data-testid="thank-you"
      >
        {{ t('account_deleted.thank_you') }}
        <IconHeart class="svg-icon text-danger ms-1" />
      </p>

      <form
        v-if="!submitted || answerId"
        @submit.prevent="submitComment"
      >
        <template v-if="!submitted">
          <p class="mb-4">{{ t('account_deleted.message') }}</p>

          <BFormRadio
            v-for="reason in reasons"
            :id="`account-deleted-reason-${reason.value}`"
            :key="reason.value"
            v-model="selected"
            name="account-deleted-reason"
            class="mb-2"
            :value="reason.value"
            :disabled="submitting"
          >
            {{ reason.label }}
          </BFormRadio>
        </template>

        <template v-if="selected === 'other' || answerId">
          <BFormTextarea
            v-model="comment"
            class="mt-3"
            rows="4"
            :aria-label="commentPlaceholder"
            :placeholder="commentPlaceholder"
            :maxlength="ACCOUNT_DELETION_COMMENT_MAX_LENGTH"
            :disabled="submitting"
          />
          <BButton
            type="submit"
            variant="primary"
            class="mt-3"
            :disabled="submitting || !comment.trim()"
          >
            {{ t('account_deleted.submit_button') }}
          </BButton>
        </template>

        <BAlert
          :model-value="failed"
          variant="danger"
          class="mt-3 mb-0"
        >
          {{ t('account_deleted.submit_error') }}
        </BAlert>
      </form>
    </div>
  </AuthLayout>
</template>

<style scoped>
.account-deleted-view {
  max-width: 420px;
}
</style>
