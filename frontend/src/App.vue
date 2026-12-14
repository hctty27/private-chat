<template>
  <router-view v-slot="{ Component, route }">
    <CoverPage v-if="(route.name === 'chat' || route.name === 'mobile-chat') && !userStore.isLoggedIn()" />
    <component :is="Component" v-else />
  </router-view>
</template>

<script setup lang="ts">
import CoverPage from './views/CoverPage.vue'
import { useUserStore } from './stores/user'

const userStore = useUserStore()
</script>
