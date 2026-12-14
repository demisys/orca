import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { compareAgentJournalItems } from '../journal/agent-session-journal-position'
import { readAgentJournalTurn } from '../lifecycle/records/agent-session-turn-record'
import {
  isAgentSessionCompactionRow,
  type AgentSessionCompactionTokens
} from './agent-session-compaction'
import type {
  AgentSessionContextUsage,
  AgentSessionContextUsed,
  AgentSessionContextWindow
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
