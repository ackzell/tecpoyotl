import type { StuckChannel } from '../shared/due'
import type { RunReport } from './publish'
import type { InvalidPost } from './repo'

export interface SummaryInput {
  report: RunReport
  invalid: InvalidPost[]
  stuck: StuckChannel[]
  threadsDaysLeft?: number
  dryRun: boolean
}

/** Markdown for the GitHub Actions run summary (and the console). */
export function formatSummary(input: SummaryInput): string {
  const { report, invalid, stuck, threadsDaysLeft, dryRun } = input
  const lines: string[] = [dryRun ? '# Publisher (dry run)' : '# Publisher']

  if (threadsDaysLeft !== undefined && threadsDaysLeft <= 7) {
    lines.push(
      '',
      threadsDaysLeft < 0
        ? '> [!CAUTION]\n> The Threads token has expired. Renew it and update `threads.tokenExpires`.'
        : `> [!WARNING]\n> The Threads token expires in ${threadsDaysLeft} day(s). Renew it and update \`threads.tokenExpires\`.`,
    )
  }

  if (dryRun) {
    lines.push('', report.planned.length ? '## Would publish' : 'Nothing is due.')
    for (const p of report.planned) {
      lines.push('', `### ${p.postId} → ${p.channel}${p.resume ? ' (check processing video)' : ''}`)
      if (p.error) {
        lines.push('', `Error: ${p.error}`)
        continue
      }
      lines.push('', '```text', p.post!.text, '```')
      if (p.post!.cardLink) lines.push(`- Card: ${p.post!.cardLink}`)
      for (const m of p.post!.media) {
        lines.push(`- ${m.type === 'video' ? 'Video' : 'Image'}: ${m.url} (alt: ${m.alt})`)
      }
    }
  } else {
    if (report.outcomes.length === 0) lines.push('', 'Nothing was due.')
    else {
      lines.push('', '| Post | Channel | Result |', '| --- | --- | --- |')
      for (const o of report.outcomes) {
        const result = !o.ok
          ? `failed: ${o.error}`
          : o.processing
            ? 'processing video; a later run finishes it'
            : o.url
              ? `[published](${o.url})`
              : 'published'
        lines.push(`| ${o.postId} | ${o.channel} | ${cell(result)} |`)
      }
    }
    for (const c of report.commitErrors) {
      lines.push(
        '',
        `**${c.postId}: published, but its status could not be pushed** (${c.error}). ` +
          'Its channels stay in `publishing`; set them to success by hand.',
      )
    }
  }

  if (stuck.length) {
    lines.push(
      '',
      '## Stuck in publishing',
      '',
      'A run stopped after claiming these. Check the platform; to retry, delete the entry from the status file.',
      '',
    )
    for (const s of stuck) lines.push(`- ${s.postId} → ${s.channel} (since ${s.since})`)
  }

  if (invalid.length) {
    lines.push('', '## Invalid posts (skipped)', '')
    for (const p of invalid) lines.push(`- **${p.id}**: ${p.errors.join('; ')}`)
  }

  return `${lines.join('\n')}\n`
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ')
}
