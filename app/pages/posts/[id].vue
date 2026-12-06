<script setup lang="ts">
const route = useRoute('posts-id')
</script>

<template>
  <div>
    <h1 class="text-xl font-bold">{{ route.params.id }}</h1>
    <p>Nothing here yet.</p>
  </div>
</template>
