import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { acpUsedEstimate } from '../acp/timeline/acp-context-usage'
import { readFreehandContextUsage } from './freehand-context-usage'
import { selectStructuredAgentSessionContextUsage } from '../../shared/agent-session/conversation-context/structured-agent-session-context-usage'

it('follows Freehand main-thread inputs through a compaction, not its summary requests or cache totals', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orca-freehand-'))
  const session = join(home, 'sessions', 'fixture')
  try {
    await mkdir(join(session, 'log'), { recursive: true })
    await writeFile(
      join(session, 'config.json'),
      '{"context_window":200000,"model":"gpt-6.3-astra"}'
    )
    await writeFile(
      join(session, 'log', 'journal.jsonl'),
      [
        '{"turn":1,"kind":"model_call","input_tokens":130000,"cached_tokens":10000,"output_tokens":150}',
        '{"turn":2,"kind":"model_call","input_tokens":178000,"purpose":"compaction"}',
        '{"turn":2,"kind":"compaction","tokens_before":180000,"estimated_tokens_after":20000}',
        '{"turn":2,"kind":"model_call","ts":1700000015.5,"latency_s":15.5,"input_tokens":24000,"cached_tokens":3000}',
        '{"turn":3,"kind":"model_call","input_tokens":96000,"purpose":"compaction"}',
        '{"turn":3,"kind":"compaction_failed"}',
        JSON.stringify({ turn: 3, kind: 'tool_call', args: 'x'.repeat(1100000) }),
        '{"turn":3,"kind":"model_call","input_tokens":'
      ].join('\n')
    )
    const readings = await readFreehandContextUsage({
      accountHome: { variable: 'FREEHAND_HOME', path: home },
      providerHandleChain: [
        {
          linkId: 'fixture',
          mintedAtFence: 1,
          observedAt: 1,
          origin: 'created',
          handle: { agent: 'freehand', transport: 'acp', nativeId: 'fixture' }
        }
      ],
      location: {
        workspaceId: 'repo',
        workspaceKind: 'folder',
        executionHostId: 'local',
        wslDistro: null
      }
    })
    const usage = selectStructuredAgentSessionContextUsage(
      [
        {
          itemId: 'compact:1',
          sequence: 1,
          revision: 1,
          observedAt: 1,
          body: {
            kind: 'turn',
            turnId: 'compact:1',
            state: 'completed',
            contextUsage: { used: acpUsedEstimate(20000, 1_699_999_990_000) }
          }
        }
      ],
      readings
    )
    expect(usage).toMatchObject({
      usedTokens: 24000,
      percentage: 12,
      promptCache: { kind: 'warm', ttlSeconds: 1800, refreshedAt: 1_700_000_000_000 },
      history: [
        { turn: 1, usedTokens: 130000, percentage: 65 },
        { turn: 2, change: 'compaction', tokensBefore: 180000, usedTokens: 20000, percentage: 10 },
        { turn: 2, usedTokens: 24000, percentage: 12 }
      ]
    })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
