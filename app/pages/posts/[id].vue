<script setup lang="ts">
const route = useRoute('posts-id')
</script>

<template>
  <div class="flex flex-col gap-4">
    <h1 class="text-2xl font-bold">{{ route.params.id }}</h1>
    <UEmpty title="Nothing here yet" icon="i-lucide-inbox" />
  </div>
</template>
