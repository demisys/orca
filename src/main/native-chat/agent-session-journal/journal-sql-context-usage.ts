import type Database from '../../sqlite/sync-database'
import { MAX_CONTEXT_HISTORY_POINTS } from '../../../shared/agent-session/conversation-context/agent-session-context-usage'
import {
  contextHistoryRow,
  type AgentSessionJournalContext
} from '../../../shared/agent-session/conversation-context/agent-session-context-history'
import { latestStructuredAgentContextFacts } from '../../../shared/agent-session/conversation-context/structured-agent-session-context-usage'
import { readAgentJournalTurn } from '../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { journalDomainContextHead } from './journal-sql-continuation-context'
import { readJournalStoredItem } from './journal-stored-output-rows'

const TURNS = `FROM journal_items INDEXED BY journal_items_turn_marker
  WHERE session_id=? AND epoch=? AND hidden=0 AND turn_marker=1 AND root=1 AND sequence>?`

/** One snapshot anchors both the recent graph and the head, even when the client paged out every turn. */
export function readJournalContextUsage(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  requireWindow = false
): AgentSessionJournalContext {
  const prefix = [target.sessionId, target.epoch] as const
  const floor = Number(
    db
      .prepare(`SELECT MAX(sequence) AS sequence FROM journal_items INDEXED BY journal_items_context_clear
    WHERE session_id=? AND epoch=? AND hidden=0 AND context_clear=1`)
      .get(...prefix)?.sequence ?? 0
  )
  // Out-of-band sessions have no window facts; don't scan all their turns on every poll.
  if (
    requireWindow &&
    !db
      .prepare(`SELECT 1 FROM journal_items INDEXED BY journal_items_context_window
    WHERE session_id=? AND epoch=? AND hidden=0 AND context_window=1 AND root=1 AND sequence>? LIMIT 1`)
      .get(...prefix, floor)
  ) {
    return { current: {} }
  }
  const turns: AgentJournalRenderItem[] = []
  let used = false
  let window = false
  const markers = db.prepare(
    `SELECT payload_json ${TURNS} ORDER BY sequence DESC, sequence_index DESC, ordinal DESC`
  )
  for (const row of markers.iterate(...prefix, floor)) {
    const item = readJournalStoredItem(db, prefix, row.payload_json)
    const facts = readAgentJournalTurn(item.body)?.contextUsage
    const full = turns.length >= MAX_CONTEXT_HISTORY_POINTS
    if (!full || facts) {
      turns.push(item)
    }
    if (!used && facts?.used) {
      used = true
      window ||= facts.used.kind === 'percentage'
    }
    window ||= !!facts?.window
    if (turns.length >= MAX_CONTEXT_HISTORY_POINTS && used && window) {
      break
    }
  }
  const current = latestStructuredAgentContextFacts(turns.toReversed())
  // An unknown head after compaction can get a live estimate before the next options read.
  if (!turns.length) {
    return { current }
  }
  const recent = turns.slice(0, MAX_CONTEXT_HISTORY_POINTS).toReversed()
  const first = recent[0]
  const offset =
    recent.length < MAX_CONTEXT_HISTORY_POINTS
      ? 0
      : Number(db.prepare(`SELECT count(*) AS total ${TURNS}`).get(...prefix, floor)?.total) -
        recent.length
  const rows = recent.map(contextHistoryRow)
  if (offset && !rows[0].window) {
    // Estimates can share a window announced before the history limit, even across a later model switch.
    const earlier = db
      .prepare(`SELECT payload_json FROM journal_items INDEXED BY journal_items_context_window
      WHERE session_id=? AND epoch=? AND hidden=0 AND context_window=1 AND root=1 AND sequence>?
        AND (sequence,sequence_index)<(?,?) ORDER BY sequence DESC, sequence_index DESC LIMIT 1`)
      .get(...prefix, floor, first.sequence, first.sequenceIndex ?? 0)
    if (earlier) {
      rows[0].window = contextHistoryRow(
        readJournalStoredItem(db, prefix, earlier.payload_json)
      ).window
    }
  }
  const changes = db.prepare(`SELECT payload_json FROM journal_items INDEXED BY journal_items_kind
    WHERE session_id=? AND epoch=? AND hidden=0 AND kind='status' AND root=1 AND sequence>=?
      AND json_extract(payload_json, '$.body.presentation')='compaction'
    ORDER BY sequence DESC, sequence_index DESC LIMIT ?`)
  for (const row of changes.iterate(...prefix, first.sequence, MAX_CONTEXT_HISTORY_POINTS)) {
    rows.push(contextHistoryRow(readJournalStoredItem(db, prefix, row.payload_json)))
  }
  return {
    current,
    journalHistory: { epoch: journalDomainContextHead(db, target).epoch, offset, rows }
  }
}
