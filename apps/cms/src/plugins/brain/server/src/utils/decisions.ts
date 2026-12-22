/**
 * Pure rules for reports and decisions: which dates are valid, which order
 * decisions come in, and which are overdue. Strapi-free, so the web app's unit
 * tests can import them (as they do utils/freshness.ts).
 */

/**
 * `value` as a real calendar day, YYYY-MM-DD, or null. Strict on purpose:
 * `new Date('2026-02-30')` rolls over to 2 March and `'2026-10-01x'` throws
 * later, so a due date is checked before anything is written.
 */
export function strictDay(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === value ? value : null;
}

/**
 * Every date in a report save that isn't a real day, as "field: value" lines.
 * Empty means the save can go ahead.
 */
export function invalidReportDates(args: { date?: string; decisions?: Array<{ due?: string }> }): string[] {
  const bad: string[] = [];
  if (args.date !== undefined && !strictDay(args.date)) bad.push(`date: ${JSON.stringify(args.date)}`);
  (args.decisions ?? []).forEach((d, i) => {
    if (d.due !== undefined && !strictDay(d.due)) bad.push(`decisions[${i}].due: ${JSON.stringify(d.due)}`);
  });
  return bad;
}

const dueOf = (d: { due?: string | null }) => (d.due ? String(d.due).slice(0, 10) : null);

/**
 * Soonest due first, undated last; ties keep the order they came in (newest
 * first from the query). Sorted in code because SQLite and Postgres put NULLs
 * at opposite ends of an ORDER BY.
 */
export function byDue<T extends { due?: string | null }>(rows: T[]): T[] {
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const x = dueOf(a.row);
      const y = dueOf(b.row);
      if (x === y) return a.i - b.i;
      if (!x) return 1;
      if (!y) return -1;
      return x.localeCompare(y);
    })
    .map(({ row }) => row);
}

/** An open decision whose due day is before `today` (YYYY-MM-DD, UTC). */
export function isOverdue(d: { status?: string; due?: string | null }, today: string): boolean {
  const due = dueOf(d);
  return d.status === 'open' && due !== null && due < today;
}

/** Open / done / dropped counts for a report's decisions. */
export function countByStatus(rows: Array<{ status?: string }>): { open: number; done: number; dropped: number } {
  const out = { open: 0, done: 0, dropped: 0 };
  for (const r of rows) if (r.status === 'open' || r.status === 'done' || r.status === 'dropped') out[r.status] += 1;
  return out;
}
