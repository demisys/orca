import { lstat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import {
  isRecord,
  isSafeFreehandSessionId
} from '../../shared/agent-hook-listener/providers/freehand/freehand-prompt-reconciliation'
import { scanFileRegionsBackwardAsync } from '../../shared/agent-hook-listener/reverse-file-region-scan'
import {
  MAX_CONTEXT_HISTORY_POINTS,
  type AgentSessionContextPoint
} from '../../shared/agent-session/conversation-context/agent-session-context-usage'
import { isLegacyAgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { freehandPromptCache } from './freehand-prompt-cache'
import { acpUsedEstimate } from '../acp/timeline/acp-context-usage'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionOptionsResult } from '../../shared/agent-session/options/protocol/agent-session-options-result'

const CONFIG_BYTES = 256 * 1024
const HISTORY_BYTES = 1024 * 1024
// Allow the Freehand hook's full scan budget to cross a large trailing tool call before the first reading.
const JOURNAL_LIMITS = { chunkBytes: 64 * 1024, maxScanBytes: 4 * 1024 * 1024 }

function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function parseRecord(line: string): Record<string, unknown> | undefined {
  try {
    const record: unknown = JSON.parse(line)
    return isRecord(record) ? record : undefined
  } catch {
    return undefined
  }
}

/** Older Freehand servers report usage only in the session journal. */
export async function readFreehandContextUsage(
  record: Pick<
    AgentSessionRecord,
    'providerHandleChain' | 'accountHome' | 'launchedAccount' | 'location'
  >
): Promise<AgentSessionOptionsResult['contextUsage']> {
  const handle = record.providerHandleChain.at(-1)?.handle
  const home = record.launchedAccount?.accountHome ?? record.accountHome
  if (
    handle?.agent !== 'freehand' ||
    !isSafeFreehandSessionId(handle.nativeId) ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(handle.nativeId) ||
    record.location.wslDistro ||
    !isLegacyAgentSessionAccountHome(home) ||
    home.variable !== 'FREEHAND_HOME' ||
    !isAbsolute(home.path)
  ) {
    return undefined
  }
  const dir = join(home.path, 'sessions', handle.nativeId)
  if (!(await lstat(dir).catch(() => null))?.isDirectory()) {
    return undefined
  }
  const config = await scanFileRegionsBackwardAsync(
    join(dir, 'config.json'),
    { chunkBytes: CONFIG_BYTES, maxScanBytes: CONFIG_BYTES },
    (data, offset) => (offset === 0 ? parseRecord(data.toString()) : undefined)
  )
  const windowTokens = tokenCount(config?.context_window)
  if (!windowTokens) {
    return undefined
  }
  const history: AgentSessionContextPoint[] = []
  let capturedAt = 0
  let promptCache: ReturnType<typeof freehandPromptCache>
  let scanned = 0
  await scanFileRegionsBackwardAsync(join(dir, 'log', 'journal.jsonl'), JOURNAL_LIMITS, (data) => {
    scanned += data.length
    for (const line of data.toString().split('\n').toReversed()) {
      if (!/"(?:model_call|compaction|transcript_edit)"/.test(line)) {
        continue
      }
      const row = parseRecord(line)
      const turn = tokenCount(row?.turn)
      if (!row || turn === undefined) {
        continue
      }
      let usedTokens: number | undefined
      let change: AgentSessionContextPoint['change']
      const tokensBefore = tokenCount(row.tokens_before)
      if (row.kind === 'model_call' && row.purpose !== 'compaction') {
        // The session config only describes the current model's window.
        if (config?.model && row.request_model && config.model !== row.request_model) {
          return true
        }
        // input_tokens already includes cache reads and writes.
        usedTokens = tokenCount(row.input_tokens)
      } else if (row.kind === 'compaction') {
        usedTokens = tokenCount(row.estimated_tokens_after)
        change = 'compaction'
      } else if (row.kind === 'transcript_edit' && !row.viewed) {
        usedTokens = tokenCount(row.tokens_after_est)
        if (!tokensBefore || !usedTokens || usedTokens >= tokensBefore) {
          continue
        }
        change = 'trim'
      }
      if (!usedTokens) {
        continue
      }
      if (history.length === 0 && typeof row.ts === 'number' && Number.isFinite(row.ts)) {
        capturedAt = Math.round(row.ts * 1000)
        const latency = row.latency_s
        promptCache = freehandPromptCache({
          model: row.request_model ?? config?.model ?? row.model,
          capturedAt,
          requestedAt:
            typeof latency === 'number' && latency >= 0
              ? capturedAt - Math.round(latency * 1000)
              : undefined,
          cachedTokens: tokenCount(row.cached_tokens),
          cacheWriteTokens: tokenCount(row.cache_write_tokens),
          edited: change !== undefined
        })
      }
      history.push({
        turn,
        usedTokens,
        windowTokens,
        percentage: Math.round((100 * usedTokens) / windowTokens),
        estimated: true,
        ...(change ? { change, tokensBefore } : {})
      })
      if (history.length >= MAX_CONTEXT_HISTORY_POINTS) {
        return true
      }
    }
    return scanned >= HISTORY_BYTES && history.length ? true : undefined
  })
  const latest = history[0]
  if (!latest?.usedTokens) {
    return undefined
  }
  return {
    current: {
      window: { tokens: windowTokens, capturedAt },
      used: acpUsedEstimate(latest.usedTokens, capturedAt, {
        readings: [
          {
            turn: latest.turn,
            usedTokens: latest.usedTokens,
            change: latest.change,
            tokensBefore: latest.tokensBefore
          }
        ],
        promptCache
      })
    },
    history: history.toReversed()
  }
}
