<script setup lang="ts">
const { user, clear } = useUserSession()

async function logout() {
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="mx-auto max-w-4xl p-4">
    <header class="mb-6 flex flex-wrap items-center gap-4 border-b pb-4">
      <nav class="flex gap-4">
        <NuxtLink to="/" exact-active-class="underline">Calendar</NuxtLink>
        <NuxtLink to="/posts/new" active-class="underline">New post</NuxtLink>
        <NuxtLink to="/status" active-class="underline">Status</NuxtLink>
      </nav>
      <div v-if="user" class="ml-auto flex gap-4">
        <span>{{ user.login }}</span>
        <button type="button" class="cursor-pointer underline" @click="logout">Log out</button>
      </div>
    </header>
    <main>
      <slot />
    </main>
  </div>
</template>
