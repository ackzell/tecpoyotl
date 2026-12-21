<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { user, clear } = useUserSession()

const navItems: NavigationMenuItem[] = [
  { label: 'Calendar', to: '/', icon: 'i-lucide-calendar' },
  { label: 'New post', to: '/posts/new', icon: 'i-lucide-square-pen' },
  { label: 'Status', to: '/status', icon: 'i-lucide-activity' },
]

const logOut = async () => {
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <UHeader title="tecpoyotl" to="/">
    <UNavigationMenu :items="navItems" />

    <template #right>
      <UColorModeButton />
      <UUser
        v-if="user"
        :name="user.login"
        :avatar="{ src: `https://github.com/${user.login}.png`, alt: user.login }"
        size="sm"
        class="hidden sm:flex"
      />
      <UButton
        v-if="user"
        label="Log out"
        icon="i-lucide-log-out"
        color="neutral"
        variant="ghost"
        @click="logOut"
      />
    </template>

    <template #body>
      <UNavigationMenu :items="navItems" orientation="vertical" class="-mx-2.5" />
    </template>
  </UHeader>

  <UMain>
    <UContainer class="py-8">
      <slot />
    </UContainer>
  </UMain>
</template>
