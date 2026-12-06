<script setup lang="ts">
definePageMeta({ layout: false })

const messages: Record<string, string> = {
  'no-access': 'That GitHub account can’t write to the tecpoyotl repo.',
  failed: 'GitHub login failed. Try again.',
}
const route = useRoute()
const error = computed(() => messages[String(route.query.error)])
</script>

<template>
  <main class="mx-auto max-w-sm p-4">
    <h1 class="mb-4 text-xl font-bold">tecpoyotl</h1>
    <p v-if="error" role="alert" class="mb-4 text-red-700">{{ error }}</p>
    <NuxtLink to="/auth/github" external class="underline">Log in with GitHub</NuxtLink>
  </main>
</template>
