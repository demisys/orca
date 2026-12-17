import type {
  AgentSessionHistoryPage,
  AgentSessionOptionChoice,
  AgentSessionStatusSummary
} from '../../../../shared/agent-session/agent-session-wire'
import { selectStructuredAgentSessionContextUsage } from '../../../../shared/agent-session/conversation-context/structured-agent-session-context-usage'
import type { AgentJournalTurnLifecycle } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { isRootAgentJournalItem } from '../../../../shared/agent-session/journal/agent-session-journal-producer'
import { readAgentJournalTurn } from '../../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import type { AgentSessionOptionsResult } from '../../../../shared/agent-session/options/protocol/agent-session-options-result'
import {
  summarizeContextUsage,
  type NativeChatContextUsageSummary
} from '../../../../shared/native-chat/native-chat-context-usage-summary'
import { subagentModelLabel } from '../../../../shared/native-chat/transcript/subagents/native-chat-subagent-entry-detail'
import { structuredAgentTurnAnchors } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-membership'

export type ReplyDetails = {
  agent: string
  model?: string
  effort?: AgentSessionOptionChoice
  usage?: NativeChatContextUsageSummary
}

type Session = Pick<AgentSessionStatusSummary, 'agent' | 'model' | 'fallbackModel' | 'effort'>

export function channelReplyDetails(
  page: AgentSessionHistoryPage,
  session: Session,
  lastReplyId: string
) {
  const { items, submissions, latestTurn } = page
  const anchors = structuredAgentTurnAnchors(items, submissions, latestTurn)
  const selections = new Map(
    submissions.map((send) => [agentJournalSubmissionKey(send.clientMessageId), send.options])
  )
  const turns = new Map<string, { agent: string; index: number; turn: AgentJournalTurnLifecycle }>()
  let agent = session.agent
  let newest = latestTurn?.itemId
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    if (item.body.kind === 'status' && item.body.harnessSwitch) {
      agent = item.body.harnessSwitch.fromAgent
    }
    const turn = readAgentJournalTurn(item.body)
    if (turn) {
      newest ??= item.itemId
      turns.set(item.itemId, { agent, index, turn })
    }
  }

  return (id: string, options?: AgentSessionOptionsResult): ReplyDetails => {
    const row = turns.get(id)
    const harness = row?.agent ?? session.agent
    const turn = row?.turn ?? (latestTurn?.itemId === id ? latestTurn.turn : undefined)
    const used = turn?.contextUsage?.used
    // A positional transcript anchor can belong to a previous turn, even a different harness.
    const opener = turn?.userItemId ? (anchors.get(id) ?? turn.userItemId) : id
    const sent = selections.get(opener)
    const latest = (newest ?? lastReplyId) === id && harness === session.agent
    const current = latest ? options?.current : undefined
    const model =
      (used?.kind === 'report' ? used.model : undefined) ??
      sent?.model ??
      (latest
        ? (current?.fallbackModel ?? session.fallbackModel ?? current?.model ?? session.model)
        : undefined)
    const effort =
      sent?.effort ??
      (latest ? (current?.reportedEffort ?? current?.effort ?? session.effort) : undefined)
    const listed =
      harness === session.agent ? options?.models.find((m) => m.id === model) : undefined
    const history = latest ? items : row && used ? items.slice(0, row.index + 1) : undefined
    const usage =
      history &&
      selectStructuredAgentSessionContextUsage(
        history,
        latest ? options?.contextUsage : undefined,
        page.epoch,
        undefined,
        page.hasOlder
      )
    return {
      agent: harness,
      model: model ? listed?.label || subagentModelLabel(model) : undefined,
      effort: effort
        ? (listed?.efforts.find((e) => e.value === effort) ?? { value: effort, label: effort })
        : undefined,
      // Only the live cache can predict the cost of the next message.
      usage: usage
        ? summarizeContextUsage(latest ? usage : { ...usage, promptCache: undefined })
        : undefined
    }
  }
}
