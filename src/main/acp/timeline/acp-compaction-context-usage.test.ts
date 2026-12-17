import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GENERIC_ACP_DIALECT } from '../acp-dialects/acp-dialect'
import {
  ANTIGRAVITY_ACP_DIALECT,
  ANTIGRAVITY_AGY_ORCA_HOME_DIALECT
} from '../acp-dialects/antigravity-dialect'
import { FREEHAND_ACP_DIALECT } from '../acp-dialects/freehand-dialect'
import { OMP_ACP_DIALECT } from '../acp-dialects/omp-dialect'
import { selectStructuredAgentSessionContextUsage } from '../../../shared/agent-session/conversation-context/structured-agent-session-context-usage'
import { AcpTimelineTranslator } from './acp-timeline-translator'

const SESSION = 'session-1'
const update = (value: unknown) => ({ sessionId: SESSION, update: value })
const usage = (used: number) => update({ sessionUpdate: 'usage_update', size: 200000, used })
const reply = (text: string) =>
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })

/** The session/update params an agent sent in a captured exchange. */
function capturedUpdates(name: string): unknown[] {
  const lines = readFileSync(join(import.meta.dirname, '../fixtures', name), 'utf8').trim()
  return lines.split('\n').flatMap((line) => {
    const { message } = JSON.parse(line)
    return message.method === 'session/update' ? [message.params] : []
  })
}

function compact(lane: AcpTimelineTranslator, frames: unknown[]) {
  lane.openPrompt('prompt-1', 1)
  lane.notification('session/update', usage(190000), 2)
  lane.promptResult('prompt-1', { stopReason: 'end_turn' }, 3)
  lane.openPrompt('compact-1', 4, 'compact:1')
  const events = frames.flatMap((frame) => lane.notification('session/update', frame, 5))
  events.push(...lane.promptResult('compact-1', { stopReason: 'end_turn' }, 6))
  return events.flatMap((event): unknown[] =>
    event.type === 'context.usage' ? [event.usage.used] : event.type === 'turn.end' ? ['end'] : []
  )
}

const ompLane = () => new AcpTimelineTranslator({ sessionId: SESSION, dialect: OMP_ACP_DIALECT })

describe('ACP compaction context usage', () => {
  it('keeps the original Astra request clock across ACP replay, then clears it on compaction', () => {
    const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: FREEHAND_ACP_DIALECT })
    const reading = (used: number, meta: Record<string, unknown>) =>
      update({
        sessionUpdate: 'usage_update',
        size: 272000,
        used,
        _meta: { 'freehand/usage': { turn: 5, model: 'gpt-6.3-astra', ...meta } }
      })
    const frame = reading(213000, {
      kind: 'model_call',
      capturedAt: 1700000015000,
      requestedAt: 1700000000000,
      cachedTokens: 196000,
      cacheWriteTokens: 16000
    })
    lane.beginLoad()
    lane.notification('session/update', frame, 1700000500000)
    const [replay] = lane.finishLoad()
    expect(replay).toMatchObject({
      type: 'context.usage',
      usage: {
        used: {
          capturedAt: 1700000015000,
          provider: {
            readings: [{ turn: 5, usedTokens: 213000 }],
            promptCache: {
              kind: 'warm',
              ttlSeconds: 1800,
              refreshedAt: 1700000000000,
              estimated: true
            }
          }
        }
      }
    })
    lane.openPrompt('compact-1', 1700000510000, 'compact:1')
    const [event] = lane.notification(
      'session/update',
      reading(39000, {
        kind: 'compaction',
        capturedAt: 1700000520000,
        tokensBefore: 213000
      }),
      1700000520010
    )
    if (replay.type !== 'context.usage' || event.type !== 'context.usage') {
      throw new Error('Missing usage reading')
    }
    expect(
      selectStructuredAgentSessionContextUsage([], { current: replay.usage }, null, event.usage)
    ).toMatchObject({
      usedTokens: 39000,
      promptCache: { kind: 'cold', capturedAt: 1700000520000 }
    })
  })

  it('takes the estimated size from Freehand’s manual compaction receipt', () => {
    const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: FREEHAND_ACP_DIALECT })
    expect(
      compact(lane, [
        reply('Context compacted: 120,341 → ~8,512 tokens; original transcript archived')
      ])
    ).toEqual([
      { kind: 'estimate', capturedAt: 6, usage: expect.objectContaining({ inputTokens: 8512 }) },
      'end'
    ])
  })

  it("restates OMP's post-compaction count, which OMP sends without a usage_update", () => {
    expect(compact(ompLane(), capturedUpdates('omp-v18-compact-success.jsonl'))).toEqual([
      { kind: 'estimate', capturedAt: 6, usage: expect.objectContaining({ inputTokens: 17109 }) },
      'end'
    ])
    expect(compact(ompLane(), capturedUpdates('omp-v18-compact-skip.jsonl'))).toEqual(['end'])
  })

  it("marks the count unknown when OMP's reply states no tokens", () => {
    expect(compact(ompLane(), [reply('Compaction complete.')])).toEqual([
      { kind: 'unknown', capturedAt: 6 },
      'end'
    ])
  })

  it('marks the count unknown when the agent reports no usage after compacting', () => {
    const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: GENERIC_ACP_DIALECT })
    expect(compact(lane, [reply('Compacted.')])).toEqual([
      { kind: 'unknown', capturedAt: 6 },
      'end'
    ])
  })

  it("keeps the agent's own usage report from the compaction turn", () => {
    const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: GENERIC_ACP_DIALECT })
    const used = compact(lane, [usage(12000), reply('Compacted.')])
    expect(used).toEqual([expect.objectContaining({ kind: 'estimate' }), 'end'])
  })

  it('drops agy pre-compaction summarization usage on success and preserves usage on failure or stop', () => {
    for (const dialect of [ANTIGRAVITY_ACP_DIALECT, ANTIGRAVITY_AGY_ORCA_HOME_DIALECT]) {
      const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect })
      expect(compact(lane, [usage(195000)])).toEqual([{ kind: 'unknown', capturedAt: 6 }, 'end'])

      const failure = new AcpTimelineTranslator({ sessionId: SESSION, dialect })
      expect(
        compact(failure, [
          reply(
            '\n\u26a0 agent executor error: pre-invocation hook: context summarization: Error 500, Message: Upstream failure, Status: INTERNAL, Details: []\n'
          )
        ])
      ).toEqual(['end'])

      const cancelled = new AcpTimelineTranslator({ sessionId: SESSION, dialect })
      cancelled.openPrompt('compact-2', 4, 'compact:2')
      const cancelEvents = [
        ...cancelled.notification('session/update', usage(195000), 5),
        ...cancelled.promptResult('compact-2', { stopReason: 'cancelled' }, 6, 'stop')
      ]
      expect(cancelEvents).toEqual([
        { type: 'turn.end', at: 6, state: 'interrupted', outcome: 'cancellation' }
      ])
    }
  })
})
