import type { Core } from '@strapi/strapi';

import { UID } from '../content-types';
import { planTopic } from '../utils/topics';

/**
 * brain-tag-videos: set the topic on videos, so brain-video-results can compare
 * a video with its topic's median. Conditional like the other write tools: a
 * topic already on a video is kept unless overwrite is true. Writes only the
 * topic, never the numbers or metadata the sync owns.
 */

const docs = (strapi: Core.Strapi, uid: string) => strapi.documents(uid as any) as any;

export type TagRequest = { video: string; topic: string | null };

export const topics = ({ strapi }: { strapi: Core.Strapi }) => ({
  async tag({ tags, overwrite = false }: { tags: TagRequest[]; overwrite?: boolean }) {
    const ids = [...new Set(tags.map((t) => t.video))];
    const rows: any[] = await docs(strapi, UID.video).findMany({
      filters: { youtubeVideoId: { $in: ids } },
      fields: ['youtubeVideoId', 'title', 'topic'],
      limit: ids.length,
    });
    const byId = new Map(rows.map((r) => [r.youtubeVideoId, r]));

    const results = [];
    for (const t of tags) {
      const row = byId.get(t.video);
      if (!row) {
        results.push({ video: t.video, action: 'not-found', reason: 'not a tracked video: brain-youtube-videos lists them' });
        continue;
      }
      const plan = planTopic(row.topic, t.topic, overwrite);
      if (plan.action === 'set' || plan.action === 'clear') {
        const topic = plan.action === 'set' ? plan.topic : null;
        await docs(strapi, UID.video).update({ documentId: row.documentId, data: { topic } });
        row.topic = topic; // a second tag for the same video in this call sees the new value
      }
      results.push({ video: t.video, title: row.title ?? null, ...plan });
    }
    const count = (a: string) => results.filter((r) => r.action === a).length;
    return {
      changed: count('set') + count('clear'),
      unchanged: count('unchanged'),
      kept: count('kept'),
      notFound: count('not-found'),
      invalid: count('invalid'),
      results,
    };
  },
});

export default topics;
