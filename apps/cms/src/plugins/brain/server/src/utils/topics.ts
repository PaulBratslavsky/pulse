/**
 * Rules for tagging videos with a topic (brain-tag-videos). Strapi-free, so the
 * web app's unit tests import them directly.
 *
 * A topic is a person's call: the sync never writes it, and a tag already on a
 * video is only replaced when the caller says overwrite. Topics compare without
 * case (brain-youtube-videos and brain-video-results filter with $eqi), so
 * "ai and mcp" and "AI and MCP" are the same topic and no write happens.
 */

export const MAX_TOPIC_LENGTH = 60;

/** Trimmed, inner whitespace collapsed; null for empty or missing (which clears a topic). */
export function normalizeTopic(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim().replace(/\s+/g, ' ');
  return t ? t : null;
}

export type TopicChange =
  | { action: 'set'; topic: string; previous: string | null }
  | { action: 'clear'; previous: string }
  | { action: 'unchanged'; topic: string | null }
  | { action: 'kept'; topic: string; requested: string | null; reason: string }
  | { action: 'invalid'; reason: string };

/** What tagging one video would do, given the topic it has now. Writes nothing. */
export function planTopic(current: string | null | undefined, requested: unknown, overwrite = false): TopicChange {
  const now = normalizeTopic(current);
  const next = normalizeTopic(requested);
  if (next && next.length > MAX_TOPIC_LENGTH) return { action: 'invalid', reason: `topic is longer than ${MAX_TOPIC_LENGTH} characters` };
  if ((now ?? '').toLowerCase() === (next ?? '').toLowerCase()) return { action: 'unchanged', topic: now };
  if (now && !overwrite) {
    return { action: 'kept', topic: now, requested: next, reason: 'already tagged; pass overwrite: true to replace it' };
  }
  if (!next) return { action: 'clear', previous: now as string };
  return { action: 'set', topic: next, previous: now };
}
