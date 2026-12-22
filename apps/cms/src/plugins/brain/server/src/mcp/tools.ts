import type { Core } from '@strapi/strapi';
import { z } from '@strapi/utils';

import { BOOTED_AT, BRAIN_GUIDE, buildInfo } from './guide';

/**
 * The marketing brain's MCP tools (phase 1: YouTube). The plugin registers
 * them on Strapi's built-in MCP server itself (./index.ts), each gated by its
 * own plugin permission action, `plugin::brain.tools.<name>` (Admin Token /
 * Role screens → Plugins tab → brain → "MCP tools"). Pulse's own tool registry
 * doesn't know about them: the brain owns its tools, as it owns its data.
 *
 * Thin shapes over the plugin's services (stats + reports). The YouTube API
 * key never appears in any result.
 *
 * Write tools are conditional (brain-save-report refuses a second report for
 * the same kind and date unless overwrite is true), partial
 * (brain-update-decision changes only what it is sent), stamped with `via`,
 * and internal: nothing is posted anywhere.
 */

export type BrainTool = {
  name: string;
  title: string;
  description: string;
  access: 'read' | 'write';
  input: () => any;
  execute: (strapi: Core.Strapi, args: any, meta: { via: string }) => Promise<unknown>;
};

const brain = (strapi: Core.Strapi, name: 'stats' | 'reports' | 'topics') => strapi.plugin('brain').service(name) as any;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'YYYY-MM-DD');
/** a whole day and nothing after it; the service also checks it is a real calendar day */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export const BRAIN_TOOLS: BrainTool[] = [
  {
    name: 'brain-guide',
    title: 'Brain: guide and version',
    description:
      'How to use the brain: what each tool is for, how to read its numbers (missing is not zero, ' +
      'when history starts, Shorts, milestones), and the rules for reports and decisions. Also says ' +
      'which build production runs (version, commit, build and boot time). Call it once at the start ' +
      'of a session.',
    access: 'read',
    input: () => z.object({}),
    execute: async () => ({ guide: BRAIN_GUIDE, build: { ...buildInfo(), bootedAt: BOOTED_AT } }),
  },

  {
    name: 'brain-health',
    title: 'Brain: data health',
    description:
      'Is the brain\'s data fresh and complete? Returns status (ok, attention, off), the sync switch ' +
      'and its last run, each tracked channel\'s newest snapshot, the day it was expected and the days ' +
      'missing in the window, overdue open decisions, the latest report, and plain-language findings. ' +
      'Call it before writing a report, and name any stale channel or missing day in the report ' +
      'instead of comparing across it.',
    access: 'read',
    input: () =>
      z.object({
        days: z.number().int().min(1).max(90).optional().describe('How many days back to look for missing snapshots (default 14)'),
      }),
    execute: (strapi, args) => (strapi.plugin('brain').service('health') as any).check({ days: args.days }),
  },

  {
    name: 'brain-youtube-channels',
    title: 'Brain: YouTube channels',
    description:
      'Every active tracked YouTube channel (ours and competitors) with its latest daily snapshot and ' +
      'the change over the last N days: subscribers, total views, long videos and Shorts published in ' +
      'the window, and the median views of its last 10 long videos. A channel whose history is younger ' +
      'than the window has baseline null and historyStartsOn set — say so rather than reporting a delta. ' +
      'Subscribers are null when a channel hides them. Start here for any YouTube question.',
    access: 'read',
    input: () =>
      z.object({
        days: z.number().int().min(1).max(365).optional().describe('Window in days (default 30)'),
      }),
    execute: (strapi, args) => brain(strapi, 'stats').channels({ days: args.days ?? 30 }),
  },

  {
    name: 'brain-youtube-videos',
    title: 'Brain: YouTube videos for a channel',
    description:
      "One channel's videos, newest first, each with its latest stored views and average views per day " +
      'since publish. Shorts are 180 s or less. Topic is set by people in the admin or with ' +
      'brain-tag-videos; untagged=true lists the videos that have none yet.',
    access: 'read',
    input: () =>
      z.object({
        channel: z.string().min(1).describe('Handle ("@Strapi") or YouTube channel id ("UC…")'),
        since: isoDate.optional().describe('Only videos published on or after this date (YYYY-MM-DD)'),
        shorts: z.enum(['yes', 'no']).optional().describe("'yes' = Shorts only, 'no' = long videos only (default both)"),
        topic: z.string().optional().describe('Exact topic, case-insensitive'),
        untagged: z.boolean().optional().describe('Only videos with no topic yet (to tag them with brain-tag-videos)'),
        limit: z.number().int().min(1).max(200).optional().describe('Max videos (default 50)'),
      }),
    execute: (strapi, args) => brain(strapi, 'stats').videos(args),
  },

  {
    name: 'brain-video-results',
    title: 'Brain: one video at 7, 30 and 90 days',
    description:
      "A video's views at ~7, ~30 and ~90 days after publish, read from the daily snapshots. A value is " +
      "null with missing='not-reached' when that day has not come yet, or missing='no-snapshot' when the " +
      'sync was not tracking the video then (videos older than the brain have no early numbers). If the ' +
      "video has a topic, topicMedian gives the same milestones' median across its channel's other videos " +
      'with that topic and format, for comparison.',
    access: 'read',
    input: () => z.object({ video: z.string().min(1).describe('YouTube video id (the 11 characters after v=)') }),
    execute: (strapi, args) => brain(strapi, 'stats').videoResults(args),
  },

  {
    name: 'brain-tag-videos',
    title: 'Brain: tag videos with a topic',
    description:
      'Set the topic on up to 100 tracked videos, so brain-video-results can compare each one with ' +
      "its topic's median. Topics compare without case. A video that already has a different topic " +
      'keeps it unless overwrite=true (a person may have set it). topic null or empty clears it, also ' +
      'only with overwrite. Writes only the topic; the daily sync never changes it. Returns what ' +
      'happened to each video: set, clear, unchanged, kept, not-found or invalid.',
    access: 'write',
    input: () =>
      z.object({
        tags: z
          .array(
            z.object({
              video: z.string().min(1).describe('YouTube video id (the 11 characters after v=)'),
              topic: z.string().max(200).nullable().describe('The topic, e.g. "Getting started"; null clears it'),
            })
          )
          .min(1)
          .max(100),
        overwrite: z.boolean().optional().describe('Replace or clear a topic a video already has'),
      }),
    execute: (strapi, args) => brain(strapi, 'topics').tag(args),
  },

  {
    name: 'brain-save-report',
    title: 'Brain: save a report',
    description:
      'Save a report (e.g. the monthly YouTube review): a Markdown summary written for people, the data ' +
      'it was written from, and optionally the decisions it proposes, each saved as an open decision ' +
      'for a person to own. One report per kind and date: a second save is refused (and the existing ' +
      'one returned) unless overwrite=true, which replaces summary and data but never removes ' +
      'decisions. Every date must be a real day (YYYY-MM-DD); if one is not, nothing is saved. ' +
      'Internal only — nothing is sent or published.',
    access: 'write',
    input: () =>
      z.object({
        summary: z.string().min(1).max(50_000).describe('The report, in Markdown'),
        data: z.record(z.string(), z.any()).optional().describe('The numbers behind it, as an object'),
        kind: z.enum(['youtube-monthly']).optional().describe("Default 'youtube-monthly'"),
        date: day.optional().describe('Report date, YYYY-MM-DD (default today, UTC)'),
        decisions: z
          .array(
            z.object({
              text: z.string().min(3).max(1000).describe('What we will do'),
              owner: z.string().max(100).optional().describe('Who owns it'),
              due: day.optional().describe('YYYY-MM-DD'),
            })
          )
          .max(20)
          .optional(),
        overwrite: z.boolean().optional().describe('Required true to replace an existing report for the same kind and date'),
      }),
    execute: (strapi, args, meta) => brain(strapi, 'reports').save(args, meta.via),
  },

  {
    name: 'brain-decisions',
    title: 'Brain: decisions',
    description:
      'Decisions recorded with reports, soonest due first (undated last), each with the report it came ' +
      'from and overdue=true when it is open and past due. Default is the open ones — read these before ' +
      'writing the next report, and say what happened to each.',
    access: 'read',
    input: () =>
      z.object({
        status: z.enum(['open', 'done', 'dropped', 'any']).optional().describe("Default 'open'"),
        owner: z.string().optional().describe('Owner contains this text'),
        limit: z.number().int().min(1).max(200).optional().describe('Max decisions (default 50)'),
      }),
    execute: (strapi, args) => brain(strapi, 'reports').decisions(args),
  },

  {
    name: 'brain-reports',
    title: 'Brain: reports',
    description:
      'Saved reports. Without date or documentId: the newest first (default 12), each with its date, ' +
      'kind and how many of its decisions are open, done and dropped. With date (YYYY-MM-DD) or ' +
      'documentId: that one report in full — its Markdown summary, the data it was written from, and ' +
      'its decisions. Read the last report before writing the next one, so the new one compares ' +
      'against its numbers.',
    access: 'read',
    input: () =>
      z.object({
        kind: z.enum(['youtube-monthly']).optional().describe('Only this kind'),
        date: day.optional().describe('Return the report for this date in full'),
        documentId: z.string().min(1).optional().describe('Return this report in full'),
        limit: z.number().int().min(1).max(100).optional().describe('Max reports in the list (default 12)'),
      }),
    execute: (strapi, args) => brain(strapi, 'reports').list(args),
  },

  {
    name: 'brain-update-decision',
    title: 'Brain: update a decision (partial)',
    description:
      "PARTIAL update of one decision — send only what changes: status (open, done, dropped) and/or " +
      'outcome (what actually happened, in a sentence or two). Close a decision only on evidence or on ' +
      "a person's word, and put that evidence in the outcome.",
    access: 'write',
    input: () =>
      z.object({
        documentId: z.string().describe('Decision documentId, from brain-decisions'),
        status: z.enum(['open', 'done', 'dropped']).optional(),
        outcome: z.string().max(4000).optional(),
      }),
    execute: (strapi, args, meta) => brain(strapi, 'reports').updateDecision(args, meta.via),
  },
];
