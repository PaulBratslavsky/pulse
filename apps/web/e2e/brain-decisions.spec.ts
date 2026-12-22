import { test, expect } from '@playwright/test'

import { byDue, countByStatus, invalidReportDates, isOverdue, strictDay } from '../../cms/src/plugins/brain/server/src/utils/decisions'

/**
 * The rules behind brain-save-report, brain-reports and brain-decisions: which
 * dates are real days, which order decisions come in, and which are overdue.
 * Pure functions, no stack.
 */

test.describe('strictDay: only a real calendar day passes', () => {
  const CASES: Array<[unknown, string | null]> = [
    ['2026-12-21', '2026-12-21'],
    ['2028-02-29', '2028-02-29'], // leap year
    ['2026-02-29', null], // not a leap year
    ['2026-02-30', null], // new Date() would roll this over to 2 March
    ['2026-13-01', null],
    ['2026-10-01x', null], // the old prefix regex let this through, then utcDay threw mid-save
    ['2026-10-01T00:00:00Z', null],
    ['2026-1-5', null],
    ['', null],
    [undefined, null],
    [20261221, null],
  ]
  for (const [input, want] of CASES) test(`${JSON.stringify(input) ?? 'undefined'} → ${want}`, () => expect(strictDay(input)).toBe(want))
})

test.describe('invalidReportDates: every bad date is named before anything is saved', () => {
  test('a valid save has none', () => {
    expect(invalidReportDates({ date: '2026-12-21', decisions: [{ due: '2026-12-23' }, {}] })).toEqual([])
  })
  test('no date at all is fine (today is used)', () => {
    expect(invalidReportDates({})).toEqual([])
  })
  test('the report date and each bad due date are listed', () => {
    expect(invalidReportDates({ date: '2026-02-30', decisions: [{ due: '2026-12-23' }, { due: '2026-10-01x' }] })).toEqual([
      'date: "2026-02-30"',
      'decisions[1].due: "2026-10-01x"',
    ])
  })
})

test.describe('byDue: soonest due first, undated last', () => {
  test('sorts by due date and keeps undated ones at the end, in their original order', () => {
    const rows = [
      { id: 'newest-undated', due: null },
      { id: 'late', due: '2027-01-15' },
      { id: 'older-undated', due: undefined },
      { id: 'soon', due: '2026-12-23' },
      { id: 'mid', due: '2027-01-09' },
    ]
    expect(byDue(rows).map((r) => r.id)).toEqual(['soon', 'mid', 'late', 'newest-undated', 'older-undated'])
  })
  test('ties keep the order they came in', () => {
    const rows = [
      { id: 'a', due: '2027-01-09' },
      { id: 'b', due: '2027-01-09' },
    ]
    expect(byDue(rows).map((r) => r.id)).toEqual(['a', 'b'])
  })
  test('an older decision due sooner is not lost behind newer ones', () => {
    // brain-decisions used to cut to `limit` newest-first before sorting
    const newer = Array.from({ length: 60 }, (_, i) => ({ id: `new-${i}`, due: '2027-06-30' }))
    const rows = [...newer, { id: 'old-but-urgent', due: '2026-12-22' }]
    expect(byDue(rows).slice(0, 50)[0].id).toBe('old-but-urgent')
  })
  test('does not change the array it is given', () => {
    const rows = [{ due: '2027-01-02' }, { due: '2027-01-01' }]
    byDue(rows)
    expect(rows[0].due).toBe('2027-01-02')
  })
})

test.describe('isOverdue', () => {
  const today = '2026-12-22'
  test('open and due yesterday', () => expect(isOverdue({ status: 'open', due: '2026-12-21' }, today)).toBe(true))
  test('open and due today is not overdue yet', () => expect(isOverdue({ status: 'open', due: today }, today)).toBe(false))
  test('done is never overdue', () => expect(isOverdue({ status: 'done', due: '2026-01-01' }, today)).toBe(false))
  test('no due date is never overdue', () => expect(isOverdue({ status: 'open', due: null }, today)).toBe(false))
  test('a datetime due is read as its day', () => expect(isOverdue({ status: 'open', due: '2026-12-21T00:00:00.000Z' }, today)).toBe(true))
})

test('countByStatus', () => {
  expect(countByStatus([{ status: 'open' }, { status: 'done' }, { status: 'open' }, { status: 'dropped' }, {}])).toEqual({
    open: 2,
    done: 1,
    dropped: 1,
  })
})
