<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  MAX_BLOCK_REASON_LENGTH,
  type AdminContentItem,
  type AdminContentStatus,
} from '@zod/admin/content.dto'
import { CONTENT_KINDS, type ContentKind } from '@zod/userContent/userContent.dto'
import { blockContent, listContent, unblockContent } from '../composables/useContentModeration'
import { vModalFocus } from '../directives/modalFocus'
import PublicProfileLink from './PublicProfileLink.vue'

const PAGE_SIZE = 24

const items = ref<AdminContentItem[]>([])
const total = ref(0)
const nextCursor = ref<string | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

const kindFilter = ref<'' | ContentKind>('')
const statusFilter = ref<AdminContentStatus>('all')

// Only the newest request may write its result, so a slow response to an
// earlier filter can't replace the current list.
let latestRequest = 0

/** Loads the page after `cursor`, or replaces the list from the top without one. */
async function fetchPage(cursor?: string) {
  const request = ++latestRequest
  loading.value = true
  error.value = null
  try {
    const res = await listContent({
      kind: kindFilter.value || undefined,
      status: statusFilter.value,
      cursor,
      pageSize: PAGE_SIZE,
    })
    if (request !== latestRequest) return
    items.value = cursor ? [...items.value, ...res.items] : res.items
    total.value = res.total
    nextCursor.value = res.nextCursor
  } catch (err) {
    if (request !== latestRequest) return
    error.value = err instanceof Error ? err.message : 'failed to load'
    if (!cursor) {
      // What is on screen belongs to an earlier filter or predates a block.
      items.value = []
      total.value = 0
      nextCursor.value = null
    }
    return
  } finally {
    if (request === latestRequest) loading.value = false
  }
  await nextTick()
  recheckSentinel()
}

function loadMore() {
  if (!loading.value && !error.value && nextCursor.value) fetchPage(nextCursor.value)
}

function retry() {
  fetchPage(nextCursor.value ?? undefined)
}

/** An event's venue or a community's contacts. Plain text: a reported link may be harmful. */
function extraLines(item: AdminContentItem) {
  return [item.event?.venue, item.community?.contactUrl, item.community?.contactEmail].filter(
    (line): line is string => !!line
  )
}

function cardImage(item: AdminContentItem) {
  return item.images[0]?.variants.find((v) => v.size === 'card')?.url
}

const pending = ref<{ action: 'block' | 'unblock'; item: AdminContentItem } | null>(null)
const reason = ref('')
const saving = ref(false)
const saveError = ref<string | null>(null)

const canConfirm = computed(
  () => !saving.value && (pending.value?.action === 'unblock' || reason.value.trim() !== '')
)

function ask(action: 'block' | 'unblock', item: AdminContentItem) {
  pending.value = { action, item }
  reason.value = ''
  saveError.value = null
}

function closeDialog() {
  if (!saving.value) pending.value = null
}

async function confirm() {
  if (!pending.value || !canConfirm.value) return
  const { action, item } = pending.value
  saving.value = true
  saveError.value = null
  try {
    if (action === 'block') await blockContent(item.id, reason.value.trim())
    else await unblockContent(item.id)
    pending.value = null
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : `${action} failed`
    return
  } finally {
    saving.value = false
  }
  await fetchPage()
}

const sentinel = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

// The observer reports only changes, so a sentinel that never left the view
// would stop the scroll. Observing it again reports where it is now.
function recheckSentinel() {
  if (!observer || !sentinel.value) return
  observer.unobserve(sentinel.value)
  observer.observe(sentinel.value)
}

onMounted(() => {
  fetchPage()
  observer = new IntersectionObserver(
    ([entry]) => {
      if (entry?.isIntersecting) loadMore()
    },
    { rootMargin: '200px' }
  )
  if (sentinel.value) observer.observe(sentinel.value)
})

onUnmounted(() => observer?.disconnect())
</script>

<template>
  <div>
    <div
      v-if="error"
      class="alert alert-danger d-flex align-items-center gap-3"
    >
      <span class="flex-grow-1">{{ error }}</span>
      <button
        type="button"
        class="btn btn-sm btn-outline-danger"
        @click="retry"
      >
        Retry
      </button>
    </div>

    <div class="mb-3 d-flex flex-wrap gap-3 align-items-center">
      <select
        id="content-kind"
        v-model="kindFilter"
        class="form-select w-auto"
        aria-label="Kind"
        @change="fetchPage()"
      >
        <option value="">All kinds</option>
        <option
          v-for="kind in CONTENT_KINDS"
          :key="kind"
          :value="kind"
        >
          {{ kind }}
        </option>
      </select>
      <select
        id="content-status"
        v-model="statusFilter"
        class="form-select w-auto"
        aria-label="Status"
        @change="fetchPage()"
      >
        <option value="all">All statuses</option>
        <option value="active">Active</option>
        <option value="blocked">Blocked</option>
      </select>
      <span class="text-muted ms-auto">{{ total }} item{{ total === 1 ? '' : 's' }}</span>
    </div>

    <div class="row row-cols-1 row-cols-md-2 row-cols-xl-3 g-3">
      <div
        v-for="item in items"
        :key="item.id"
        class="col"
        data-testid="content-item"
      >
        <div class="card h-100">
          <img
            v-if="cardImage(item)"
            :src="cardImage(item)"
            class="card-img-top content-image"
            loading="lazy"
            alt=""
          />
          <div class="card-body d-flex flex-column gap-2">
            <div class="d-flex flex-wrap gap-2">
              <span class="badge bg-secondary">{{ item.kind }}</span>
              <span
                v-if="!item.isVisible"
                class="badge bg-warning text-dark"
                >Hidden by author</span
              >
            </div>
            <p
              class="content-text mb-0"
              :title="item.content"
            >
              {{ item.content }}
            </p>
            <p
              v-if="item.community?.description"
              class="content-text small mb-0"
            >
              {{ item.community.description }}
            </p>
            <div
              v-for="line in extraLines(item)"
              :key="line"
              class="small text-break"
            >
              {{ line }}
            </div>
            <div class="small text-muted d-flex align-items-center gap-2">
              <span>{{ item.postedBy.publicName }}, {{ item.createdAt.toLocaleDateString() }}</span>
              <PublicProfileLink
                class="ms-auto"
                :profile-id="item.postedBy.id"
              />
            </div>
            <div
              v-if="item.moderation"
              class="alert alert-danger small p-2 mb-0"
            >
              <strong>Blocked {{ item.moderation.flaggedAt.toLocaleDateString() }}</strong>
              <div class="reason-text">{{ item.moderation.reason }}</div>
            </div>
          </div>
          <div class="card-footer">
            <button
              v-if="item.moderation"
              type="button"
              class="btn btn-sm btn-outline-primary"
              @click="ask('unblock', item)"
            >
              Unblock
            </button>
            <button
              v-else
              type="button"
              class="btn btn-sm btn-outline-danger"
              @click="ask('block', item)"
            >
              Block
            </button>
          </div>
        </div>
      </div>
    </div>

    <p
      v-if="!loading && !error && items.length === 0"
      class="text-center text-muted"
    >
      No content
    </p>

    <div
      ref="sentinel"
      class="text-center text-muted py-2"
    >
      <span v-if="loading">Loading...</span>
    </div>

    <template v-if="pending">
      <div
        v-modal-focus
        class="modal d-block"
        tabindex="-1"
        @click.self="closeDialog"
        @keydown.escape="closeDialog"
      >
        <div class="modal-dialog">
          <div class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title">
                {{ pending.action === 'block' ? 'Block this content?' : 'Unblock this content?' }}
              </h5>
            </div>
            <div class="modal-body">
              <div
                class="dialog-text mb-3"
                data-testid="dialog-content"
              >
                <p>{{ pending.item.content }}</p>
                <p v-if="pending.item.community?.description">
                  {{ pending.item.community.description }}
                </p>
                <div
                  v-for="line in extraLines(pending.item)"
                  :key="line"
                >
                  {{ line }}
                </div>
              </div>
              <template v-if="pending.action === 'block'">
                <label
                  for="block-reason"
                  class="form-label"
                  >Reason</label
                >
                <textarea
                  id="block-reason"
                  v-model="reason"
                  class="form-control"
                  rows="4"
                  :maxlength="MAX_BLOCK_REASON_LENGTH"
                ></textarea>
                <div class="form-text">The author will see this reason exactly as written.</div>
              </template>
              <p
                v-else
                class="text-muted small mb-0"
              >
                The author can change it again. If they had hidden it, it stays hidden.
              </p>
              <div
                v-if="saveError"
                class="alert alert-danger mt-2 mb-0"
              >
                {{ saveError }}
              </div>
            </div>
            <div class="modal-footer">
              <button
                type="button"
                class="btn btn-secondary"
                :disabled="saving"
                @click="closeDialog"
              >
                Cancel
              </button>
              <button
                type="button"
                class="btn"
                :class="pending.action === 'block' ? 'btn-danger' : 'btn-primary'"
                :disabled="!canConfirm"
                @click="confirm"
              >
                <template v-if="saving">Saving...</template>
                <template v-else>{{
                  pending.action === 'block' ? 'Block content' : 'Unblock content'
                }}</template>
              </button>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-backdrop show"></div>
    </template>
  </div>
</template>

<style scoped>
.content-image {
  height: 180px;
  object-fit: cover;
}

.content-text {
  display: -webkit-box;
  -webkit-line-clamp: 5;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.dialog-text {
  max-height: 40vh;
  overflow-y: auto;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.reason-text {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
</style>
