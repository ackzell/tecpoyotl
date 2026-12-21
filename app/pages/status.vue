<script setup lang="ts">
import type { Channel } from '#shared/channels'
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

const stateColors = {
  draft: 'neutral',
  pending: 'neutral',
  scheduled: 'info',
  publishing: 'warning',
  processing: 'warning',
  success: 'success',
  done: 'success',
  failed: 'error',
} as const

// Full names, so the build finds them and bundles the icons.
const channelIcons: Record<Channel, string> = {
  bluesky: 'i-simple-icons-bluesky',
  mastodon: 'i-simple-icons-mastodon',
  facebook: 'i-simple-icons-facebook',
  threads: 'i-simple-icons-threads',
  linkedin: 'i-simple-icons-linkedin',
  x: 'i-simple-icons-x',
  instagram: 'i-simple-icons-instagram',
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
  <div class="flex flex-col gap-8">
    <div class="flex items-center justify-between gap-4">
      <h1 class="text-2xl font-bold">Status</h1>
      <UButton
        label="Refresh"
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="outline"
        :loading="loading"
        @click="refresh"
      />
    </div>

    <section class="flex flex-col gap-4">
      <h2 class="text-lg font-bold">Clock</h2>
      <UAlert
        v-if="clock.error.value"
        role="alert"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="Couldn’t load the clock"
        :description="errorMessage(clock.error.value)"
      />
      <UCard v-else-if="clockState">
        <dl class="grid gap-4 sm:grid-cols-3">
          <div>
            <dt class="text-sm text-muted">Next run</dt>
            <dd v-if="clockState.next">
              <time :datetime="clockState.next">{{ formatTime(clockState.next) }}</time>
              <template v-if="clockState.reason"> ({{ reasons[clockState.reason] }})</template>
            </dd>
            <dd v-else>None: nothing is waiting</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">Publisher last reported</dt>
            <dd v-if="clockState.lastWake">
              <time :datetime="clockState.lastWake.received">
                {{ formatTime(clockState.lastWake.received) }}
              </time>
            </dd>
            <dd v-else>Never</dd>
          </div>
          <div class="min-w-0">
            <dt class="text-sm text-muted">Last run started by the clock</dt>
            <dd v-if="clockState.lastDispatch" class="wrap-anywhere">
              <time :datetime="clockState.lastDispatch.at">
                {{ formatTime(clockState.lastDispatch.at) }}
              </time>
              <template v-if="clockState.lastDispatch.ok">: worked</template>
              <span v-else class="text-error">: failed. {{ clockState.lastDispatch.error }}</span>
            </dd>
            <dd v-else>Never</dd>
          </div>
        </dl>
      </UCard>
      <p v-else-if="clock.data.value" class="text-muted">The clock has never been set.</p>
    </section>

    <UAlert
      v-if="repo.error.value"
      role="alert"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Couldn’t load the posts"
      :description="errorMessage(repo.error.value)"
    />
    <template v-else-if="view">
      <section v-if="view.problems.length" class="flex flex-col gap-4">
        <h2 class="text-lg font-bold">Problems</h2>
        <UAlert
          v-for="problem in view.problems"
          :key="problem.file"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="problem.file"
        >
          <template #description>
            <ul class="list-disc pl-4 wrap-anywhere">
              <li v-for="error in problem.errors" :key="error">{{ error }}</li>
            </ul>
          </template>
        </UAlert>
      </section>

      <section class="flex flex-col gap-4">
        <h2 class="text-lg font-bold">Posts</h2>
        <UEmpty v-if="!view.posts.length" title="No posts yet" icon="i-lucide-inbox" />
        <UCard v-for="post in view.posts" :key="post.id" as="article">
          <template #header>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-bold wrap-anywhere">
                <ULink :to="`/posts/${post.id}`">{{ post.id }}</ULink>
              </h3>
              <UBadge :label="post.state" :color="stateColors[post.state]" variant="subtle" />
              <UBadge v-if="post.overdue" label="overdue" color="warning" variant="subtle" />
              <time
                v-if="post.publishAt"
                :datetime="post.publishAt"
                class="text-sm text-muted sm:ml-auto"
              >
                {{ formatTime(post.publishAt) }}
              </time>
            </div>
          </template>

          <div class="grid gap-6 lg:grid-cols-2">
            <ul class="flex flex-col gap-3">
              <li v-for="channel in post.channels" :key="channel.channel">
                <div class="flex flex-wrap items-center gap-2">
                  <UIcon :name="channelIcons[channel.channel]" class="size-4 shrink-0" />
                  <strong>{{ channel.channel }}</strong>
                  <UBadge
                    :label="channel.state"
                    :color="stateColors[channel.state]"
                    variant="subtle"
                    size="sm"
                  />
                  <time v-if="channel.at" :datetime="channel.at" class="text-sm text-muted">
                    {{ formatTime(channel.at) }}
                  </time>
                  <ULink
                    v-if="channel.url"
                    :to="channel.url"
                    target="_blank"
                    rel="noopener"
                    class="text-sm underline"
                  >
                    View post
                  </ULink>
                </div>
                <p v-if="channel.state === 'failed'" class="text-sm text-error wrap-anywhere">
                  {{ channel.error }}
                  ({{ channel.attempts ?? 1 }} failed,
                  {{ channel.willRetry ? 'will retry' : 'won’t retry' }})
                </p>
                <p v-if="channel.stuck" class="text-sm text-warning wrap-anywhere">
                  Stuck: the run stopped halfway. Check {{ channel.channel }} for the post; if it
                  isn’t there, delete this entry from status/{{ post.id }}.json to retry.
                </p>
              </li>
            </ul>

            <div
              class="flex min-w-0 flex-col gap-4 border-t border-default pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6"
            >
              <p v-if="post.content.body" class="whitespace-pre-wrap wrap-anywhere">
                {{ post.content.body }}
              </p>
              <div v-for="{ channel, text } in post.content.overrides" :key="channel">
                <p class="flex items-center gap-2 text-sm text-muted">
                  <UIcon :name="channelIcons[channel]" class="size-4 shrink-0" />
                  Only on {{ channel }}
                </p>
                <p class="whitespace-pre-wrap wrap-anywhere">{{ text }}</p>
              </div>
              <ULink
                v-if="post.content.link"
                :to="post.content.link"
                target="_blank"
                rel="noopener"
                class="text-sm underline wrap-anywhere"
              >
                {{ post.content.link }}
              </ULink>
              <div v-if="post.content.media.length" class="flex flex-wrap gap-2">
                <template v-for="item in post.content.media" :key="item.url">
                  <video
                    v-if="item.kind === 'video'"
                    :src="item.url"
                    :aria-label="item.alt"
                    controls
                    preload="metadata"
                    class="max-h-64 max-w-full rounded-md"
                  />
                  <a v-else :href="item.url" target="_blank" rel="noopener">
                    <img
                      :src="item.url"
                      :alt="item.alt"
                      loading="lazy"
                      class="max-h-64 max-w-full rounded-md"
                    />
                  </a>
                </template>
              </div>
            </div>
          </div>
        </UCard>
      </section>
    </template>
  </div>
</template>
