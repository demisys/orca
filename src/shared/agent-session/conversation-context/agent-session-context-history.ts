import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { compareAgentJournalItems } from '../journal/agent-session-journal-position'
import { readAgentJournalTurn } from '../lifecycle/records/agent-session-turn-record'
import {
  isAgentSessionCompactionRow,
  type AgentSessionCompactionTokens
} from './agent-session-compaction'
import {
  MAX_CONTEXT_HISTORY_POINTS,
  type AgentSessionContextPoint,
  type AgentSessionProviderReading,
  sameAgentSessionContextUsage,
  type AgentSessionContextUsage,
  type AgentSessionContextUsed,
  type AgentSessionContextWindow
} from './agent-session-context-usage'

type HistoryRow = Pick<
  AgentJournalRenderItem,
  'sequence' | 'sequenceIndex' | 'revision' | 'itemId'
> & {
  window?: AgentSessionContextWindow
  used?: AgentSessionContextUsed
  compaction?: AgentSessionCompactionTokens
  thread?: true
}

/** The newest main-thread turns, independent of the client's transcript page. */
export type AgentSessionContextHistory = {
  epoch: string
  offset: number
  rows: readonly HistoryRow[]
}

export type AgentSessionJournalContext = {
  current: AgentSessionContextUsage
  journalHistory?: AgentSessionContextHistory
}

/** Keep row identity for live revisions, not transcript content or past category breakdowns. */
export function contextHistoryRow(item: AgentJournalRenderItem): HistoryRow {
  const { sequence, sequenceIndex, itemId, revision, body } = item
  const position = { sequence, sequenceIndex, itemId, revision }
  if (isAgentSessionCompactionRow(body)) {
    return {
      ...position,
      compaction: body.compaction ?? {},
      ...(item.turnScope?.kind === 'thread' ? { thread: true } : {})
    }
  }
  const { used, window } = readAgentJournalTurn(body)?.contextUsage ?? {}
  return { ...position, window, used: used?.kind === 'report' ? { ...used, categories: [] } : used }
}

export function mergeContextHistory(
  loaded: readonly AgentJournalRenderItem[],
  journal?: AgentSessionContextHistory
): HistoryRow[] {
  const rows = new Map(journal?.rows.map((row) => [row.itemId, row]))
  const first = journal?.rows[0]
  for (const item of loaded) {
    if (first && compareAgentJournalItems(item, first) < 0) {
      continue
    }
    const saved = rows.get(item.itemId)
    if (!saved || item.revision > saved.revision) {
      rows.set(item.itemId, contextHistoryRow(item))
    }
  }
  return [...rows.values()].sort(compareAgentJournalItems)
}

/** A provider can report several responses and edits before Orca closes a single chat turn. */
export function providerContextHistory(
  loaded: readonly AgentJournalRenderItem[],
  journal: AgentSessionContextHistory | undefined,
  current: AgentSessionContextUsage,
  external: readonly AgentSessionContextPoint[] = []
): AgentSessionContextPoint[] | undefined {
  const readings = current.used?.kind === 'estimate' ? current.used.provider?.readings : undefined
  const windowTokens = current.window?.tokens
  if (!readings?.length || !windowTokens) {
    return undefined
  }
  const first = readings[0]
  const prior: AgentSessionProviderReading[] = []
  for (const { used, window } of mergeContextHistory(loaded, journal)) {
    if (used?.kind !== 'estimate' || !used.provider || window?.tokens !== windowTokens) {
      continue
    }
    if (sameAgentSessionContextUsage({ used }, { used: current.used })) {
      break
    }
    const tail = used.provider.readings.at(-1)
    // Manual compaction is a separate chat turn with the same number as the preceding request.
    if (tail && (tail.turn < first.turn || (tail.turn === first.turn && first.change))) {
      prior.push(...used.provider.readings)
    }
  }
  const points = [...prior, ...readings].slice(-MAX_CONTEXT_HISTORY_POINTS).map((point) => ({
    ...point,
    windowTokens,
    estimated: true,
    percentage: Math.round((100 * point.usedTokens) / windowTokens)
  }))
  if (!external.length || points.length === MAX_CONTEXT_HISTORY_POINTS) {
    return points
  }
  // Use the file only to fill missing readings; a truncated tail cannot replace a longer live series.
  const key = (point: AgentSessionContextPoint) => `${point.turn}:${point.change ?? ''}`
  const known = new Set(points.map(key))
  const last = points.at(-1)!
  const missing = external.filter(
    (point) =>
      point.windowTokens === windowTokens && point.turn <= last.turn && !known.has(key(point))
  )
  return [...missing, ...points].sort((a, b) => a.turn - b.turn).slice(-MAX_CONTEXT_HISTORY_POINTS)
}
