<script setup lang="ts">
import { ref } from 'vue'
import ProfileTrustPanel from '../components/ProfileTrustPanel.vue'
import UserContentModerationPanel from '../components/UserContentModerationPanel.vue'

const activeTab = ref<'profile' | 'content'>('profile')
</script>

<template>
  <div>
    <h2 class="mb-4">Moderation</h2>

    <ul class="nav nav-tabs mb-3">
      <li class="nav-item">
        <button
          type="button"
          class="nav-link"
          :class="{ active: activeTab === 'profile' }"
          @click="activeTab = 'profile'"
        >
          Profile
        </button>
      </li>
      <li class="nav-item">
        <button
          type="button"
          class="nav-link"
          :class="{ active: activeTab === 'content' }"
          @click="activeTab = 'content'"
        >
          User content
        </button>
      </li>
    </ul>

    <ProfileTrustPanel v-if="activeTab === 'profile'" />
    <UserContentModerationPanel v-else />
  </div>
</template>
