import { useEffect, type Dispatch, type SetStateAction } from 'react'
import {
  AGENT_SESSION_INITIAL_HISTORY_LIMIT,
  type AgentSessionHistoryPage,
  type AgentSessionHistoryResult,
  type AgentSessionStatusSummary
} from '../../../../shared/agent-session/agent-session-wire'
import { addressKey, type ChannelMember } from '../../../../shared/agent-session/agent-channels'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { isRootAgentJournalItem } from '../../../../shared/agent-session/journal/agent-session-journal-producer'
import { readAgentJournalTurn } from '../../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import type { AgentSessionOptionsResult } from '../../../../shared/agent-session/options/protocol/agent-session-options-result'
import {
  personTypistOf,
  type PersonTypist
} from '../../../../shared/agent-session/journal/agent-journal-typed-by'
import { agentJournalCardReturnedItemIds } from '../../../../shared/agent-session/requests/agent-session-queued-submission'
import { channelReplyDetails, type ReplyDetails } from './channel-reply-details'
import { readStamp } from './channel-status'

export type ChannelMessage = {
  id: string
  time: number
  kind: 'user' | 'assistant' | 'failure' | 'attention'
  text: string
  typist?: PersonTypist
  turnId?: string
  reply?: ReplyDetails
}
export type ChannelHistory = { revision: string; messages: ChannelMessage[]; failed?: boolean }

function channelMessages({
  items,
  submissions,
  latestTurn
}: AgentSessionHistoryPage): ChannelMessage[] {
  const returned = agentJournalCardReturnedItemIds(submissions)
  const turns = new Map<string, ChannelMessage>()
  const messages: ChannelMessage[] = []
  const running = new Set<string>()
  // A busy turn's opening row may have fallen outside the bounded tail.
  if (latestTurn?.turn.state === 'running') {
    running.add(latestTurn.itemId)
  }
  let fallback = ''
  for (const item of items) {
    const { itemId, body } = item
    if (isRootAgentJournalItem(item) && readAgentJournalTurn(body)?.state === 'running') {
      running.add(itemId)
    }
  }
  for (const item of items) {
    if (!isRootAgentJournalItem(item) || returned.has(item.itemId)) {
      continue
    }
    const { itemId, body, observedAt, turnScope } = item
    if (readAgentJournalTurn(body)) {
      fallback = itemId
      continue
    }
    if (body.kind === 'status' && body.failure) {
      messages.push({ id: itemId, time: observedAt, kind: 'failure', text: body.text })
      continue
    }
    if (body.kind !== 'message' || body.from || body.command?.idle) {
      continue
    }
    const text = body.blocks
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
      .trim()
    if (!text) {
      continue
    }
    if (body.role === 'user') {
      fallback = itemId
      messages.push({
        id: itemId,
        time: observedAt,
        kind: 'user',
        text,
        typist: personTypistOf(body.typedBy)
      })
    } else if (body.role === 'assistant') {
      const turn = turnScope?.kind === 'turn' ? turnScope.turnItemId : fallback
      if (!running.has(turn)) {
        turns.set(turn, {
          id: itemId,
          time: body.completedAt ?? observedAt,
          kind: 'assistant',
          turnId: turn,
          text
        })
      }
    }
  }
  return [...messages, ...turns.values()].sort((a, b) => a.time - b.time)
}

export function historyRevision(status: AgentSessionStatusSummary) {
  return (
    readStamp(status) ??
    JSON.stringify([status.status, status.statusStartedAt, status.latestPrompt])
  )
}

export function ChannelHistoryReader({
  member,
  status,
  setHistory
}: {
  member: ChannelMember
  status: AgentSessionStatusSummary
  setHistory: Dispatch<SetStateAction<Record<string, ChannelHistory>>>
}) {
  const { executionHostId, sessionId } = member
  const key = addressKey(member)
  const revision = historyRevision(status)
  const { agent } = status
  useEffect(() => {
    const target = structuredAgentSessionTargetForHost(executionHostId)
    if (!target) {
      return
    }
    const abort = new AbortController()
    function publish(result: ChannelHistory) {
      if (!abort.signal.aborted) {
        setHistory((old) => ({ ...old, [key]: result }))
      }
    }
    void callStructuredAgentSession<AgentSessionHistoryResult>(
      target,
      'agentSession.history',
      { sessionId, direction: 'tail', limit: AGENT_SESSION_INITIAL_HISTORY_LIMIT },
      { signal: abort.signal }
    )
      .then(({ page }) => {
        if (page.sessionId !== sessionId) {
          throw new Error('Unexpected session in channel history')
        }
        const messages = channelMessages(page)
        const lastReplyId = messages.findLast((message) => message.kind === 'assistant')?.turnId
        if (lastReplyId === undefined) {
          publish({ revision, messages })
          return
        }
        const details = channelReplyDetails(page, agent, lastReplyId)
        function showReplies(options?: AgentSessionOptionsResult) {
          publish({
            revision,
            messages: messages.map((message) =>
              message.turnId === undefined
                ? message
                : { ...message, reply: details(message.turnId, options) }
            )
          })
        }
        showReplies()
        if (page.latestTurn?.turn.state === 'running' || abort.signal.aborted) {
          return
        }
        // Some providers (including Freehand) report usage only through options.
        void callStructuredAgentSession<AgentSessionOptionsResult>(
          target,
          'agentSession.options',
          { sessionId },
          { signal: abort.signal }
        )
          .then(showReplies)
          .catch(() => {})
      })
      .catch(() => publish({ revision, messages: [], failed: true }))
    return () => abort.abort()
  }, [executionHostId, sessionId, key, revision, setHistory, agent])
  return null
}
