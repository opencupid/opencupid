<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useMyProfileRouteState } from '@/features/myprofile/composables/useMyProfileRouteState'
import { useMyProfileViewModel } from '@/features/myprofile/composables/useMyProfileViewModel'
import { LocationSchema } from '@zod/dto/location.dto'
import type { OwnerPost } from '@zod/post/post.dto'
import type { OwnerEvent } from '@zod/event/event.dto'
import type { OwnerCommunity } from '@zod/community/community.dto'
import type { OwnerUserContent } from '@zod/userContent/publicContent.dto'
import FloatingButton from '@/features/shared/components/FloatingButton.vue'
import MyContentList from '@/features/userContent/components/MyContentList.vue'
import UserContentCreateMenu from '@/features/userContent/components/UserContentCreateMenu.vue'
import EditPostDialog from './EditPostDialog.vue'
import EditEventDialog from '@/features/events/components/EditEventDialog.vue'
import EditCommunityDialog from '@/features/community/components/EditCommunityDialog.vue'
import { useI18n } from 'vue-i18n'
import { useUserContentStore } from '@/features/userContent/stores/userContentStore'

const { t } = useI18n()

defineOptions({ name: 'PostsOrchestrator' })

const router = useRouter()
const { subView, editingPostId, editingEventId, editingCommunityId } = useMyProfileRouteState()
const { formData } = useMyProfileViewModel(false)

const editingPost = ref<OwnerPost | undefined>()
const editingEvent = ref<OwnerEvent | undefined>()
const editingCommunity = ref<OwnerCommunity | undefined>()
const defaultLocation = computed(() => LocationSchema.parse(formData?.location ?? {}))

const contentStore = useUserContentStore()
const contentList = ref<InstanceType<typeof MyContentList>>()

watch(
  editingPostId,
  (postId) => {
    if (postId && !editingPost.value) {
      router.replace({ name: 'MePosts' })
    }
    if (!postId) {
      editingPost.value = undefined
    }
  },
  { immediate: true }
)

watch(
  editingEventId,
  (eventId) => {
    if (eventId && !editingEvent.value) {
      router.replace({ name: 'MePosts' })
    }
    if (!eventId) {
      editingEvent.value = undefined
    }
  },
  { immediate: true }
)

watch(
  editingCommunityId,
  (communityId) => {
    if (communityId && !editingCommunity.value) {
      router.replace({ name: 'MePosts' })
    }
    if (!communityId) {
      editingCommunity.value = undefined
    }
  },
  { immediate: true }
)

function openCreatePost() {
  editingPost.value = undefined
  router.push({ name: 'MeCreatePost' })
}

function openCreateEvent() {
  editingEvent.value = undefined
  router.push({ name: 'MeCreateEvent' })
}

function openCreateCommunity() {
  editingCommunity.value = undefined
  router.push({ name: 'MeCreateCommunity' })
}

function handleEdit(item: OwnerUserContent) {
  switch (item.kind) {
    case 'post':
      editingPost.value = item
      router.push({ name: 'MeEditPost', params: { postId: item.id } })
      break
    case 'event':
      editingEvent.value = item
      router.push({ name: 'MeEditEvent', params: { eventId: item.id } })
      break
    case 'community':
      editingCommunity.value = item
      router.push({ name: 'MeEditCommunity', params: { communityId: item.id } })
      break
  }
}

function deleteItem(item: OwnerUserContent) {
  switch (item.kind) {
    case 'post':
      return contentStore.deletePost(item.id)
    case 'event':
      return contentStore.deleteEvent(item.id)
    case 'community':
      return contentStore.deleteCommunity(item.id)
  }
}

function toggleVisibility(item: OwnerUserContent) {
  const isVisible = item.isVisible !== false
  switch (item.kind) {
    case 'post':
      return isVisible ? contentStore.hidePost(item.id) : contentStore.showPost(item.id)
    case 'event':
      return contentStore.updateEvent(item.id, { isVisible: !isVisible })
    case 'community':
      return contentStore.updateCommunity(item.id, { isVisible: !isVisible })
  }
}

// A refused change means the list is out of date, e.g. the item was blocked meanwhile.
async function handleDelete(item: OwnerUserContent) {
  if (!confirm(t('posts.messages.confirm_delete'))) return
  const result = await deleteItem(item)
  if (!result.success) await contentList.value?.reload()
}

async function handleHide(item: OwnerUserContent) {
  const result = await toggleVisibility(item)
  if (!result.success) await contentList.value?.reload()
}
</script>

<template>
  <template v-if="subView === 'myposts'">
    <MyContentList
      ref="contentList"
      @intent:edit="handleEdit"
      @intent:delete="handleDelete"
      @intent:hide="handleHide"
    />

    <FloatingButton>
      <UserContentCreateMenu
        @create:post="openCreatePost"
        @create:event="openCreateEvent"
        @create:community="openCreateCommunity"
      />
    </FloatingButton>
  </template>
  <EditPostDialog
    v-else-if="subView === 'editpost'"
    :post="editingPost"
    :is-edit="!!editingPost"
    :default-location="defaultLocation"
    @cancel="router.replace({ name: 'MePosts' })"
    @saved="router.replace({ name: 'MePosts' })"
  />
  <EditEventDialog
    v-else-if="subView === 'editevent'"
    :event="editingEvent"
    :is-edit="!!editingEvent"
    :default-location="defaultLocation"
    @cancel="router.replace({ name: 'MePosts' })"
    @saved="router.replace({ name: 'MePosts' })"
  />
  <EditCommunityDialog
    v-else-if="subView === 'editcommunity'"
    :community="editingCommunity"
    :is-edit="!!editingCommunity"
    :default-location="defaultLocation"
    @cancel="router.replace({ name: 'MePosts' })"
    @saved="router.replace({ name: 'MePosts' })"
  />
</template>
