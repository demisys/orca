// Turn rows persist context facts across restart; writes target open/newest turns and replace their namesake, so newest facts win.

import {
  contextTokensFromUsage,
  MAX_CONTEXT_HISTORY_POINTS,
  type AgentSessionContextPoint,
  type AgentSessionContextUsage,
  type AgentSessionContextUsageCategory,
  type AgentSessionContextUsed,
  type AgentSessionContextWindow,
  type AgentSessionPromptCache
} from './agent-session-context-usage'
import {
  isAgentSessionCompactionRow,
  type AgentSessionCompactionTokens
} from './agent-session-compaction'
import {
  mergeContextHistory,
  providerContextHistory,
  type AgentSessionContextHistory
} from './agent-session-context-history'
import { isRootAgentJournalItem } from '../journal/agent-session-journal-producer'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import type { AgentSessionOptionsResult } from '../options/protocol/agent-session-options-result'
import { readAgentJournalTurn } from '../lifecycle/records/agent-session-turn-record'
import {
  isAgentSessionContextClear,
  latestAgentSessionContextClearSequence
} from './agent-session-context-clear'

export type StructuredAgentContextUsage = {
  /** Null, with the window, when the provider states only a percentage. */
  usedTokens: number | null
  windowTokens: number | null
  /** Rounded and unclamped, so an over-limit session reads above 100. */
  percentage: number
  /** True when the count comes from the last response rather than a report. */
  estimated: boolean
  /** The provider's breakdown; empty for an estimate. */
  categories: readonly AgentSessionContextUsageCategory[]
  promptCache?: AgentSessionPromptCache
  history?: readonly AgentSessionContextPoint[]
}

type ContextFactSource = Pick<AgentJournalRenderItem, 'sequence' | 'body'>

/** Resolve each newest fact independently in any iteration order; missing parts stay absent. */
export function latestStructuredAgentContextFacts(
  items: Iterable<ContextFactSource>,
  minimumSequence = 0
): AgentSessionContextUsage {
  let used: { sequence: number; fact: AgentSessionContextUsed } | null = null
  let window: { sequence: number; fact: AgentSessionContextWindow } | null = null
  let promptCache: { sequence: number; fact: AgentSessionPromptCache } | null = null
  for (const item of items) {
    if (isAgentSessionContextClear(item.body) && item.sequence > minimumSequence) {
      minimumSequence = item.sequence
      if (used && used.sequence <= minimumSequence) {
        used = null
      }
      if (window && window.sequence <= minimumSequence) {
        window = null
      }
      if (promptCache && promptCache.sequence <= minimumSequence) {
        promptCache = null
      }
    }
    if (item.sequence <= minimumSequence) {
      continue
    }
    const facts = readAgentJournalTurn(item.body)?.contextUsage
    if (facts?.used && (used === null || item.sequence >= used.sequence)) {
      used = { sequence: item.sequence, fact: facts.used }
    }
    if (facts?.window && (window === null || item.sequence >= window.sequence)) {
      window = { sequence: item.sequence, fact: facts.window }
    }
    if (facts?.promptCache && (promptCache === null || item.sequence >= promptCache.sequence)) {
      promptCache = { sequence: item.sequence, fact: facts.promptCache }
    }
  }
  return {
    ...(used ? { used: used.fact } : {}),
    ...(window ? { window: window.fact } : {}),
    ...(promptCache ? { promptCache: promptCache.fact } : {})
  }
}

/** Loaded rows reach the live head and outrank wholeJournal; use the host answer only for missing parts from older rows. */
export function selectStructuredAgentContextUsage(
  items: readonly AgentJournalRenderItem[],
  wholeJournal?: AgentSessionContextUsage,
  minimumSequence = 0,
  live?: AgentSessionContextUsage | null,
  historySource?: {
    history?: readonly AgentSessionContextPoint[]
    journalHistory?: AgentSessionContextHistory
    hasOlder?: boolean
  }
): StructuredAgentContextUsage | null {
  const clearedSequence = latestAgentSessionContextClearSequence(items)
  const floor = Math.max(minimumSequence, clearedSequence)
  const rows = items.filter(
    (item) =>
      item.sequence > floor &&
      isRootAgentJournalItem(item) &&
      (item.body.kind === 'turn' ||
        (item.body.kind === 'status' &&
          (item.body.turnLifecycle || isAgentSessionCompactionRow(item.body))))
  )
  const loaded = latestStructuredAgentContextFacts(rows)
  const fallback = clearedSequence > minimumSequence ? undefined : wholeJournal
  const journal = fallback ? historySource?.journalHistory : undefined
  const external = fallback && historySource?.history
  const last = external?.at(-1)
  const measured =
    loaded.used?.kind === 'estimate' ? loaded.used.provider?.readings.at(-1) : undefined
  // Legacy compaction receipts lack a window. Never replace a measured ACP call by timestamp alone.
  const newerExternal =
    !journal &&
    last &&
    fallback?.used &&
    (measured
      ? last.turn > measured.turn
      : !loaded.used || fallback.used.capturedAt > loaded.used.capturedAt)
  const persisted = newerExternal ? fallback : { ...fallback, ...loaded }
  const current = mergeLiveContextUsage(persisted, live)
  const usage = summarizeStructuredAgentContextFacts(current)
  if (!usage) {
    return null
  }
  const provider =
    !journal && external && current.used === fallback?.used
      ? external
      : providerContextHistory(rows, journal, current, external)
  // A paged transcript on an older host has no absolute turn numbers.
  if (historySource?.hasOlder && !journal && !provider) {
    return usage
  }
  const history = provider ?? contextHistory(rows, current, live, journal)
  return history.length > 1 ? { ...usage, history } : usage
}

/** Fill missing loaded-window facts from the host's whole-journal answer; a floor from another epoch is ignored. */
export function selectStructuredAgentSessionContextUsage(
  journalItems: readonly AgentJournalRenderItem[],
  support: AgentSessionOptionsResult['contextUsage'],
  journalEpoch?: string | null,
  live?: AgentSessionContextUsage | null,
  hasOlder = false
): StructuredAgentContextUsage | null {
  const epoch = support?.journalHistory?.epoch ?? support?.contextFloor?.epoch
  const sameEpoch = !epoch || !journalEpoch || epoch === journalEpoch
  return selectStructuredAgentContextUsage(
    journalItems,
    sameEpoch ? support?.current : undefined,
    sameEpoch ? support?.contextFloor?.sequence : 0,
    live,
    { history: support?.history, journalHistory: support?.journalHistory, hasOlder }
  )
}

function mergeLiveContextUsage(
  persisted: AgentSessionContextUsage,
  live: AgentSessionContextUsage | null | undefined
): AgentSessionContextUsage {
  if (!live) {
    return persisted
  }
  const used =
    live.used && (!persisted.used || live.used.capturedAt >= persisted.used.capturedAt)
      ? live.used
      : persisted.used
  const window =
    live.window && (!persisted.window || live.window.capturedAt >= persisted.window.capturedAt)
      ? live.window
      : persisted.window
  return {
    ...(used ? { used } : {}),
    ...(window ? { window } : {})
  }
}

function summarizeStructuredAgentContextFacts({
  used: fact,
  window,
  promptCache
}: AgentSessionContextUsage): StructuredAgentContextUsage | null {
  const clock = fact?.kind === 'estimate' && fact.provider ? fact.provider.promptCache : promptCache
  const cache = clock ? { promptCache: clock } : {}
  if (fact?.kind === 'report') {
    return {
      usedTokens: fact.usedTokens,
      windowTokens: fact.windowTokens,
      percentage: fact.percentage,
      estimated: false,
      categories: fact.categories,
      ...cache
    }
  }
  if (fact?.kind === 'percentage') {
    return {
      usedTokens: null,
      windowTokens: null,
      percentage: Math.round(fact.percentage),
      estimated: false,
      categories: []
    }
  }
  // `unknown`, or a kind a newer host writes that this client cannot measure.
  if (fact?.kind !== 'estimate') {
    return null
  }
  // The writer holds estimates back across a model change, so the newest window is this model's.
  if (!window) {
    return null
  }
  const usedTokens = contextTokensFromUsage(fact.usage)
  return {
    usedTokens,
    windowTokens: window.tokens,
    percentage: Math.round((usedTokens / window.tokens) * 100),
    estimated: true,
    categories: [],
    ...cache
  }
}

/** Turn rows open before their status rows but get their final reading in a later revision. */
function contextHistory(
  rows: readonly AgentJournalRenderItem[],
  current: AgentSessionContextUsage,
  live?: AgentSessionContextUsage | null,
  journal?: AgentSessionContextHistory
): AgentSessionContextPoint[] {
  const points: AgentSessionContextPoint[] = []
  let turn = journal?.offset ?? 0
  let window: AgentSessionContextWindow | undefined
  let reading: AgentSessionContextUsed | undefined
  let pending: AgentSessionCompactionTokens | undefined
  function finishTurn(): void {
    const usage = summarizeStructuredAgentContextFacts({ used: reading, window })
    reading = undefined
    if (!usage) {
      return
    }
    const { usedTokens, windowTokens, percentage, estimated } = usage
    const last = points.at(-1)
    if (!pending && last?.change && last.turn === turn && last.usedTokens === usedTokens) {
      return
    }
    points.push({
      turn,
      usedTokens,
      windowTokens,
      percentage,
      estimated,
      ...(pending ? { change: 'compaction', tokensBefore: pending.tokensBefore } : {})
    })
    pending = undefined
  }
  for (const item of mergeContextHistory(rows, journal)) {
    if (!item.compaction) {
      finishTurn()
      turn++
      reading = item.used
      window = item.window ?? window
      if (reading?.kind === 'report') {
        window = { tokens: reading.windowTokens, capturedAt: reading.capturedAt }
      }
      // An unloaded page can supply a window, but a later model's window cannot fill earlier gaps.
      if (!window && reading && current.window && current.window.capturedAt <= reading.capturedAt) {
        window = current.window
      }
    } else {
      if (item.thread) {
        finishTurn()
      }
      pending = item.compaction
      if (turn && pending.tokensAfter && window) {
        points.push({
          turn,
          usedTokens: pending.tokensAfter,
          windowTokens: window.tokens,
          percentage: Math.round((100 * pending.tokensAfter) / window.tokens),
          estimated: false,
          change: 'compaction',
          tokensBefore: pending.tokensBefore
        })
        pending = undefined
      }
    }
  }
  if (live?.used && current.used === live.used) {
    reading = live.used
    window = current.window
  }
  finishTurn()
  return points.slice(-MAX_CONTEXT_HISTORY_POINTS)
}
