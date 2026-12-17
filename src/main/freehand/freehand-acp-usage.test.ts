import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { selectStructuredAgentSessionContextUsage as select } from '../../shared/agent-session/conversation-context/structured-agent-session-context-usage'
import { agentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { AcpStructuredLane } from '../acp/journal/acp-structured-lane'
import { acpStructuredAgentDefinition } from '../acp/session/acp-structured-agent-definitions'
import { acpUsedEstimate } from '../acp/timeline/acp-context-usage'
import { providerTimelineSink } from '../native-chat/agent-session-timeline/provider-timeline-plan'
import { createStructuredAgentSessionLogger } from '../native-chat/agent-session-wire/host/structured-agent-session-logger'
import {
  HOST_TEST_SESSION,
  hostTestRestingOptionsRecord
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { readStructuredSessionContext } from '../native-chat/agent-session-wire/options/structured-agent-session-context'
import { FREEHAND_LAUNCH_SPEC } from './freehand-acp-launch-spec'

const start = 1700000000000

async function freehandSession() {
  const rig = await createQueuedMessageTestRig()
  const sink = providerTimelineSink(rig.providerEvents())!
  const lane = new AcpStructuredLane({
    sink,
    sessionId: HOST_TEST_SESSION,
    agent: 'freehand',
    agentName: 'Freehand',
    generation: 'gen',
    providerSessionId: 'fixture',
    dialect: FREEHAND_LAUNCH_SPEC.dialect,
    logger: createStructuredAgentSessionLogger(),
    onInputAccepted: () => {},
    onFailed: (why) => {
      throw new Error(why)
    }
  })
  const definition = acpStructuredAgentDefinition(FREEHAND_LAUNCH_SPEC)
  const record = agentSessionConversationView({
    ...hostTestRestingOptionsRecord(),
    provider: 'freehand',
    accountHome: { variable: 'FREEHAND_HOME', path: rig.root },
    providerHandleChain: [
      {
        linkId: 'fixture',
        mintedAtFence: 1,
        observedAt: 1,
        origin: 'created',
        handle: { transport: 'acp', agent: 'freehand', nativeId: 'fixture' }
      }
    ]
  })
  const read = async () => {
    await sink.written?.()
    const { sessionContext } = await readStructuredSessionContext(
      rig.journal().reads,
      definition,
      () => record
    )
    return sessionContext.contextUsage
  }
  const { translator } = lane
  const update = (turn: number, used: number, meta: Record<string, unknown> = {}) => {
    const capturedAt = start + turn * 100
    const usage = {
      turn,
      kind: 'model_call',
      model: 'gpt-6.3-astra',
      capturedAt,
      requestedAt: capturedAt - 100,
      cachedTokens: 5000,
      ...meta
    }
    const update = {
      sessionUpdate: 'usage_update',
      size: 200000,
      used,
      _meta: { 'freehand/usage': usage }
    }
    lane.apply(
      translator.notification('session/update', { sessionId: 'fixture', update }, capturedAt)
    )
  }
  onTestFinished(async () => {
    lane.dispose()
    await rig.host.collaboratorsForTests().clientDelivery.drainStatusWrites()
    await rig.dispose()
  })
  const session = join(rig.root, 'sessions', 'fixture')
  await mkdir(join(session, 'log'), { recursive: true })
  await writeFile(join(session, 'config.json'), '{"model":"gpt-6.3-astra","context_window":200000}')
  const journal = join(session, 'log', 'journal.jsonl')
  await writeFile(
    journal,
    '{"turn":1,"kind":"model_call","ts":1700000000.101,"latency_s":3.101,"input_tokens":51000,"cached_tokens":5000}'
  )
  return { lane, translator, journal, read, update }
}

it('keeps ACP readings across empty turns and tool loops without carrying the clock to a different model', async () => {
  const { lane, translator, journal, read, update } = await freehandSession()
  expect(select([], await read())?.promptCache).toMatchObject({ refreshedAt: start - 3000 })
  lane.apply(translator.openPrompt('one', start).events)
  update(1, 51000)
  lane.apply(translator.promptResult('one', { stopReason: 'end_turn' }, start + 105))
  lane.apply(translator.openPrompt('two', start + 110).events)
  const warm = { usedTokens: 51000, promptCache: { kind: 'warm', refreshedAt: start } }
  expect(select([], await read())).toMatchObject(warm)
  await writeFile(journal, '')
  lane.apply(translator.promptResult('two', { stopReason: 'cancelled' }, start + 111))
  expect(select([], await read())).toMatchObject(warm)
  lane.apply(translator.openPrompt('three', start + 120).events)
  update(2, 11000, { kind: 'compaction', tokensBefore: 55000, capturedAt: start + 130 })
  update(2, 15000)
  const during = await read()
  expect(select([], during)?.history).toMatchObject([
    { turn: 1, usedTokens: 51000 },
    { turn: 2, usedTokens: 11000, change: 'compaction', tokensBefore: 55000 },
    { turn: 2, usedTokens: 15000 }
  ])
  update(3, 26000)
  update(4, 37000)
  const after = await read()
  const truncated = {
    ...after!,
    history: [{ turn: 4, usedTokens: 37000, windowTokens: 200000, estimated: true, percentage: 19 }]
  }
  expect(select([], truncated)?.history?.map((p) => p.usedTokens)).toEqual([
    51000, 11000, 15000, 26000, 37000
  ])
  const newer = {
    window: { tokens: 200000, capturedAt: start + 500 },
    used: acpUsedEstimate(14000, start + 500)
  }
  expect(select([], after, null, newer)?.promptCache).toBeUndefined()
  expect(
    select(
      [
        {
          itemId: 'other',
          sequence: 100,
          observedAt: start + 500,
          revision: 1,
          body: { kind: 'turn', turnId: 'other', state: 'completed', contextUsage: newer }
        }
      ],
      after
    )?.promptCache
  ).toBeUndefined()
  update(5, 42000, { model: 'different-model' })
  lane.apply(translator.promptResult('three', { stopReason: 'end_turn' }, start + 510))
  expect(select([], await read())?.promptCache).toBeUndefined()
})

it('keeps a standard usage update when the page and FreeHand metadata are missing', async () => {
  const { lane, translator, journal, read } = await freehandSession()
  lane.apply(translator.openPrompt('plain', start).events)
  const update = { sessionUpdate: 'usage_update', size: 200000, used: 66000 }
  lane.apply(
    translator.notification('session/update', { sessionId: 'fixture', update }, start + 200)
  )
  lane.apply(translator.promptResult('plain', { stopReason: 'end_turn' }, start + 210))
  const withFile = select([], await read())
  expect(withFile?.usedTokens).toBe(66000)
  expect(withFile?.promptCache).toBeUndefined()
  await writeFile(journal, '')
  expect(select([], await read())?.usedTokens).toBe(66000)
})

it('keeps a legacy call, trim and manual compaction sharing one provider turn', async () => {
  const { lane, translator, read, update } = await freehandSession()
  lane.apply([{ type: 'turn.open', turn: 'compact:1', at: start + 110 }])
  lane.apply(translator.openPrompt('compact', start + 110, 'compact:1').events)
  update(1, 40000, { kind: 'transcript_edit', tokensBefore: 51000, capturedAt: start + 120 })
  expect(select([], await read())?.history?.map((p) => p.usedTokens)).toEqual([51000, 40000])
  update(1, 8800, { kind: 'compaction', tokensBefore: 40000, capturedAt: start + 130 })
  lane.apply(translator.promptResult('compact', { stopReason: 'end_turn' }, start + 140))
  expect(select([], await read())?.history).toMatchObject([
    { turn: 1, usedTokens: 51000 },
    { turn: 1, usedTokens: 40000, change: 'trim' },
    { turn: 1, usedTokens: 8800, change: 'compaction' }
  ])
})

it('appends a newer file-only call without dropping the persisted ACP prefix', async () => {
  const { lane, translator, journal, read, update } = await freehandSession()
  lane.apply(translator.openPrompt('one', start).events)
  update(1, 51000)
  update(2, 66000)
  lane.apply(translator.promptResult('one', { stopReason: 'end_turn' }, start + 210))
  lane.apply(translator.openPrompt('two', start + 220).events)
  await writeFile(
    journal,
    '{"turn":3,"kind":"model_call","ts":1700000000.3,"latency_s":0.05,"input_tokens":75000,"cached_tokens":10000}'
  )
  const usage = select([], await read())
  expect(usage?.usedTokens).toBe(75000)
  expect(usage?.history?.map((p) => p.usedTokens)).toEqual([51000, 66000, 75000])
})
