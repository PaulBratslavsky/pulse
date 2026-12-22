import { test, expect } from '@playwright/test'

import { MAX_TOPIC_LENGTH, normalizeTopic, planTopic } from '../../cms/src/plugins/brain/server/src/utils/topics'

/**
 * What brain-tag-videos does to one video, given the topic it has now. A
 * person's tag is kept unless the caller says overwrite; topics compare
 * without case, as the read tools filter them.
 */

test.describe('normalizeTopic', () => {
  const CASES: Array<[unknown, string | null]> = [
    ['Getting started', 'Getting started'],
    ['  AI   and  MCP ', 'AI and MCP'],
    ['', null],
    ['   ', null],
    [null, null],
    [undefined, null],
    [42, null],
  ]
  for (const [input, want] of CASES) test(`${JSON.stringify(input) ?? 'undefined'} → ${want}`, () => expect(normalizeTopic(input)).toBe(want))
})

test.describe('planTopic', () => {
  test('an untagged video gets the topic', () => {
    expect(planTopic(null, 'Getting started')).toEqual({ action: 'set', topic: 'Getting started', previous: null })
  })
  test('the same topic in another case changes nothing', () => {
    expect(planTopic('AI and MCP', 'ai and mcp')).toEqual({ action: 'unchanged', topic: 'AI and MCP' })
  })
  test("a person's tag is kept without overwrite", () => {
    expect(planTopic('Migration', 'Getting started')).toMatchObject({ action: 'kept', topic: 'Migration', requested: 'Getting started' })
  })
  test('overwrite replaces it', () => {
    expect(planTopic('Migration', 'Getting started', true)).toEqual({ action: 'set', topic: 'Getting started', previous: 'Migration' })
  })
  test('clearing needs overwrite too', () => {
    expect(planTopic('Migration', null)).toMatchObject({ action: 'kept' })
    expect(planTopic('Migration', '', true)).toEqual({ action: 'clear', previous: 'Migration' })
  })
  test('clearing an untagged video changes nothing', () => {
    expect(planTopic(null, null)).toEqual({ action: 'unchanged', topic: null })
  })
  test('whitespace is cleaned before comparing', () => {
    expect(planTopic('Getting started', '  Getting   started ')).toEqual({ action: 'unchanged', topic: 'Getting started' })
  })
  test(`a topic over ${MAX_TOPIC_LENGTH} characters is refused`, () => {
    expect(planTopic(null, 'x'.repeat(MAX_TOPIC_LENGTH + 1))).toMatchObject({ action: 'invalid' })
    expect(planTopic(null, 'x'.repeat(MAX_TOPIC_LENGTH))).toMatchObject({ action: 'set' })
  })
})
