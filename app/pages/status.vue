<script setup lang="ts">
import { buildStatusView } from '#shared/status-view'

const { clear } = useUserSession()
const repo = useFetch('/api/repo')
const clock = useFetch('/api/clock')

const loading = computed(() => repo.status.value === 'pending' || clock.status.value === 'pending')
// Rebuilt on each load, so `now` is the time of the last refresh.
const view = computed(() => repo.data.value && buildStatusView(repo.data.value, new Date()))
const clockState = computed(() => clock.data.value?.state)

const reasons = {
  wake: 'a post is due',
  retry: 'retrying a failed start',
  check: 'checking that the last run reported back',
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** The server route's own message, when there is one. */
const errorMessage = (error: { data?: unknown; message: string }) =>
  (error.data as { message?: string } | undefined)?.message ?? error.message

async function refresh() {
  await Promise.all([repo.refresh(), clock.refresh()])
}

// The session or the GitHub token ran out.
watch(
  () => repo.error.value?.status === 401 || clock.error.value?.status === 401,
  async (expired) => {
    if (!expired) return
    await clear()
    await navigateTo('/login')
  },
  { immediate: true },
)
</script>

<template>
  <div>
    <h1 class="text-xl font-bold">Status</h1>
    <button type="button" class="cursor-pointer underline" :disabled="loading" @click="refresh">
      {{ loading ? 'Loading…' : 'Refresh' }}
    </button>

    <section class="mt-6">
      <h2 class="text-lg font-bold">Clock</h2>
      <p v-if="clock.error.value" role="alert">
        Couldn’t load the clock: {{ errorMessage(clock.error.value) }}
      </p>
      <dl v-else-if="clockState">
        <dt><strong>Next run</strong></dt>
        <dd v-if="clockState.next">
          <time :datetime="clockState.next">{{ formatTime(clockState.next) }}</time>
          <template v-if="clockState.reason"> ({{ reasons[clockState.reason] }})</template>
        </dd>
        <dd v-else>None: nothing is waiting</dd>

        <dt><strong>Publisher last reported</strong></dt>
        <dd v-if="clockState.lastWake">
          <time :datetime="clockState.lastWake.received">
            {{ formatTime(clockState.lastWake.received) }}
          </time>
        </dd>
        <dd v-else>Never</dd>

        <dt><strong>Last run started by the clock</strong></dt>
        <dd v-if="clockState.lastDispatch">
          <time :datetime="clockState.lastDispatch.at">
            {{ formatTime(clockState.lastDispatch.at) }}
          </time>
          <template v-if="clockState.lastDispatch.ok">: worked</template>
          <template v-else>: failed. {{ clockState.lastDispatch.error }}</template>
        </dd>
        <dd v-else>Never</dd>
      </dl>
      <p v-else-if="clock.data.value">The clock has never been set.</p>
    </section>

    <p v-if="repo.error.value" role="alert">
      Couldn’t load the posts: {{ errorMessage(repo.error.value) }}
    </p>
    <template v-else-if="view">
      <section v-if="view.problems.length" class="mt-6">
        <h2 class="text-lg font-bold">Problems</h2>
        <ul class="list-disc pl-6">
          <li v-for="problem in view.problems" :key="problem.file">
            <strong>{{ problem.file }}</strong>
            <ul class="list-disc pl-6">
              <li v-for="error in problem.errors" :key="error">{{ error }}</li>
            </ul>
          </li>
        </ul>
      </section>

      <section class="mt-6">
        <h2 class="text-lg font-bold">Posts</h2>
        <p v-if="!view.posts.length">No posts yet.</p>
        <article v-for="post in view.posts" :key="post.id" class="mt-4">
          <h3 class="font-bold">
            <NuxtLink :to="`/posts/${post.id}`">{{ post.id }}</NuxtLink>
          </h3>
          <p>
            <em>{{ post.state }}<template v-if="post.overdue"> (overdue)</template></em>
            <template v-if="post.publishAt">
              · <time :datetime="post.publishAt">{{ formatTime(post.publishAt) }}</time>
            </template>
          </p>
          <ul class="list-disc pl-6">
            <li v-for="channel in post.channels" :key="channel.channel">
              <strong>{{ channel.channel }}</strong>: <em>{{ channel.state }}</em>{{ ' ' }}
              <time v-if="channel.at" :datetime="channel.at">{{ formatTime(channel.at) }}</time>
              {{ ' ' }}
              <a
                v-if="channel.url"
                :href="channel.url"
                target="_blank"
                rel="noopener"
                class="underline"
                >View post</a
              >
              <p v-if="channel.state === 'failed'">
                {{ channel.error }}
                ({{ channel.attempts ?? 1 }} failed,
                {{ channel.willRetry ? 'will retry' : 'won’t retry' }})
              </p>
              <p v-if="channel.stuck">
                Stuck: the run stopped halfway. Check {{ channel.channel }} for the post; if it
                isn’t there, delete this entry from status/{{ post.id }}.json to retry.
              </p>
            </li>
          </ul>
        </article>
      </section>
    </template>
  </div>
</template>
