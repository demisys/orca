import type { AgentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { structuredAgentSessionThreadGoalReport } from '../operations/structured-agent-session-thread-goal'
import type { AgentSessionJournalReads } from '../../agent-session-journal/journal-reads'
import type { StructuredAgentDefinition } from '../providers/structured-agent-definition'

// Out-of-band providers have no turn facts, so don't scan the entire journal on each refresh.
export async function readStructuredSessionContext(
  reads: AgentSessionJournalReads,
  definition: StructuredAgentDefinition | null,
  conversation: () => AgentSessionConversationView | null
) {
  const readProvider = definition?.readContextUsage
  const source = readProvider && conversation()
  const [floor, goalSource, journal, external] = await Promise.all([
    reads.contextFloor(),
    reads.threadGoalSource(),
    !readProvider && definition?.capabilities.contextUsage ? reads.contextUsage() : undefined,
    source && readProvider ? readProvider(source) : undefined
  ])
  // The model, permission mode, rewind phase or provider session can change during the read.
  const record = conversation()
  const sameSession =
    source &&
    record &&
    source.currentFence === record.currentFence &&
    source.providerHandleChain.at(-1)?.linkId === record.providerHandleChain.at(-1)?.linkId &&
    source.providerContextBoundary?.operationId === record.providerContextBoundary?.operationId
  const readings = readProvider
    ? {
        ...(sameSession && external ? external : { current: {} }),
        refreshWhileRunning: true as const
      }
    : journal
  const contextFloor = floor ? { contextFloor: floor } : {}
  return {
    record,
    sessionContext: {
      ...structuredAgentSessionThreadGoalReport(
        definition?.capabilities.threadGoal === true,
        goalSource,
        { ...contextFloor, afterFence: record?.providerContextBoundary?.afterFence }
      ),
      ...(readings ? { contextUsage: { ...readings, ...contextFloor } } : {})
    }
  }
}
