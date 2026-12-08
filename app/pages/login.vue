<script setup lang="ts">
definePageMeta({ layout: false })

const loginErrors: Record<string, string> = {
  'no-access': 'That GitHub account can’t write to the tecpoyotl repo.',
  failed: 'GitHub login failed. Try again.',
}
const route = useRoute()
const loginError = computed(() => loginErrors[String(route.query.error)])
</script>

<template>
  <main class="flex min-h-dvh items-center justify-center p-4">
    <UCard class="w-full max-w-sm">
      <template #header>
        <h1 class="text-xl font-bold">tecpoyotl</h1>
        <p class="text-sm text-muted">Social post scheduler</p>
      </template>

      <div class="flex flex-col gap-4">
        <UAlert
          v-if="loginError"
          role="alert"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-alert"
          :title="loginError"
        />
        <UButton
          to="/auth/github"
          external
          label="Log in with GitHub"
          icon="i-lucide-github"
          size="lg"
          block
        />
      </div>
    </UCard>
  </main>
</template>
