import type { Core } from '@strapi/strapi';

import { UID } from '../content-types';
import { byDue, countByStatus, invalidReportDates, isOverdue } from '../utils/decisions';
import { utcDay } from '../utils/youtube-math';

/**
 * Reports and the decisions they record. Written by agents through
 * brain-save-report / brain-update-decision, read back by the next report so
 * "what did we decide last month, and did it work?" has an answer.
 *
 * Same rules as Pulse's draft tools: writes are conditional (a second report
 * for the same kind and date is refused unless overwrite is true), updates are
 * partial, every write is stamped with `via`, and nothing leaves Pulse.
 */

/** decisions are a handful a month; this only guards against a runaway table */
const MAX_DECISIONS_SCANNED = 1000;

const docs = (strapi: Core.Strapi, uid: string) => strapi.documents(uid as any) as any;

const shapeDecision = (d: any, today = utcDay()) => ({
  documentId: d.documentId,
  text: d.text,
  owner: d.owner ?? null,
  due: d.due ?? null,
  status: d.status,
  outcome: d.outcome ?? null,
  overdue: isOverdue(d, today),
  ...(d.report ? { report: { documentId: d.report.documentId, date: d.report.date, kind: d.report.kind } } : {}),
});

export type NewDecision = { text: string; owner?: string; due?: string };

export const reports = ({ strapi }: { strapi: Core.Strapi }) => ({
  async save(
    args: { date?: string; kind?: string; summary: string; data?: unknown; decisions?: NewDecision[]; overwrite?: boolean },
    via: string
  ) {
    // every date is checked before anything is written, so a bad due date can't
    // leave a report saved without the rest of its decisions
    const invalid = invalidReportDates(args);
    if (invalid.length) {
      return { saved: false, reason: `not a real date (use YYYY-MM-DD): ${invalid.join(', ')}` };
    }
    const date = args.date ?? utcDay();
    const kind = args.kind ?? 'youtube-monthly';
    const existing: any = await docs(strapi, UID.report).findFirst({ filters: { kind, date } });
    if (existing && !args.overwrite) {
      return {
        saved: false,
        reason: `a ${kind} report for ${date} already exists — pass overwrite: true to replace its summary and data`,
        existing: { documentId: existing.documentId, via: existing.via ?? null, updatedAt: existing.updatedAt },
      };
    }

    const fields = { summary: args.summary, data: args.data ?? null, via };
    const report: any = existing
      ? await docs(strapi, UID.report).update({ documentId: existing.documentId, data: fields })
      : await docs(strapi, UID.report).create({ data: { date, kind, ...fields } });

    // decisions are only ever added here, never replaced: on an overwrite the
    // earlier ones stay, with whatever status people have given them since
    const created = [];
    for (const d of args.decisions ?? []) {
      const row = await docs(strapi, UID.decision).create({
        data: { report: report.documentId, text: d.text, owner: d.owner ?? null, due: d.due ?? null, status: 'open', via },
      });
      created.push(shapeDecision(row));
    }
    return { saved: true, overwritten: Boolean(existing), documentId: report.documentId, date, kind, decisions: created, via };
  },

  async decisions({ status = 'open', owner, limit = 50 }: { status?: string; owner?: string; limit?: number } = {}) {
    const filters: any = {
      ...(status !== 'any' ? { status } : {}),
      ...(owner ? { owner: { $containsi: owner } } : {}),
    };
    // all matching rows are sorted before the limit is applied: cutting by
    // newest first would drop an older decision that is due sooner
    const [rows, total]: [any[], number] = await Promise.all([
      docs(strapi, UID.decision).findMany({
        filters,
        populate: { report: { fields: ['date', 'kind'] } },
        sort: 'createdAt:desc',
        limit: MAX_DECISIONS_SCANNED,
      }),
      docs(strapi, UID.decision).count({ filters }),
    ]);
    const today = utcDay();
    const sorted = byDue(rows);
    return {
      status,
      today,
      total,
      returned: Math.min(limit, sorted.length),
      overdue: sorted.filter((d) => isOverdue(d, today)).length,
      decisions: sorted.slice(0, limit).map((d) => shapeDecision(d, today)),
    };
  },

  /**
   * Without date or documentId: the newest reports, each with its decision
   * counts. With one of them: that report in full (summary, data, decisions),
   * so the next report can compare against it.
   */
  async list({ kind, limit = 12, date, documentId }: { kind?: string; limit?: number; date?: string; documentId?: string } = {}) {
    if (date || documentId) {
      const filters: any = documentId ? { documentId } : { date, ...(kind ? { kind } : {}) };
      const row: any = await docs(strapi, UID.report).findFirst({
        filters,
        sort: 'date:desc',
        populate: { decisions: true },
      });
      if (!row) return { error: `no report found for ${documentId ? `documentId ${documentId}` : `date ${date}${kind ? ` and kind ${kind}` : ''}`}` };
      const today = utcDay();
      return {
        report: {
          documentId: row.documentId,
          date: row.date,
          kind: row.kind,
          via: row.via ?? null,
          updatedAt: row.updatedAt,
          summary: row.summary,
          data: row.data ?? null,
          decisionCounts: countByStatus(row.decisions ?? []),
          decisions: byDue(row.decisions ?? []).map((d: any) => shapeDecision(d, today)),
        },
      };
    }
    const filters: any = kind ? { kind } : {};
    const [rows, total] = await Promise.all([
      docs(strapi, UID.report).findMany({
        filters,
        fields: ['date', 'kind', 'via', 'updatedAt'],
        populate: { decisions: { fields: ['status'] } },
        sort: 'date:desc',
        limit,
      }),
      docs(strapi, UID.report).count({ filters }),
    ]);
    return {
      total,
      reports: (rows as any[]).map((r) => ({
        documentId: r.documentId,
        date: r.date,
        kind: r.kind,
        via: r.via ?? null,
        updatedAt: r.updatedAt,
        decisionCounts: countByStatus(r.decisions ?? []),
      })),
    };
  },

  async updateDecision(args: { documentId: string; status?: string; outcome?: string }, via: string) {
    const existing: any = await docs(strapi, UID.decision).findOne({ documentId: args.documentId });
    if (!existing) return { error: `decision ${args.documentId} not found` };
    const data: Record<string, unknown> = {};
    if (args.status !== undefined) data.status = args.status;
    if (args.outcome !== undefined) data.outcome = args.outcome;
    if (!Object.keys(data).length) return { error: 'nothing to update — pass status and/or outcome' };
    const row = await docs(strapi, UID.decision).update({
      documentId: args.documentId,
      data: { ...data, via },
      populate: { report: { fields: ['date', 'kind'] } },
    });
    return { updated: true, changed: Object.keys(data), decision: shapeDecision(row) };
  },
});

export default reports;
