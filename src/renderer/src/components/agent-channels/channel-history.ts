import { useEffect, type Dispatch, type SetStateAction } from 'react'
import {
  AGENT_SESSION_INITIAL_HISTORY_LIMIT,
  type AgentSessionHistoryPage,
  type AgentSessionHistoryResult,
  type AgentSessionStatusSummary
} from '../../../../shared/agent-session/agent-session-wire'
import {
  addressKey,
  type AgentChannel,
  type ChannelMember
} from '../../../../shared/agent-session/agent-channels'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { isRootAgentJournalItem } from '../../../../shared/agent-session/journal/agent-session-journal-producer'
import { readAgentJournalTurn } from '../../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import type { AgentSessionOptionsResult } from '../../../../shared/agent-session/options/protocol/agent-session-options-result'
import {
  personTypistOf,
  type PersonTypist
} from '../../../../shared/agent-session/journal/agent-journal-typed-by'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { newestOpenStructuredAgentSessionAsyncQuestion } from '../../../../shared/agent-session/view/structured-agent-session-async-questions'
import { structuredAgentSessionAwaitedPrompt } from '../../../../shared/agent-session/view/structured-agent-session-awaited-prompt'
import { agentJournalCardReturnedItemIds } from '../../../../shared/agent-session/requests/agent-session-queued-submission'
import { channelReplyDetails, type ReplyDetails } from './channel-reply-details'
import { channelMail, type ChannelPeerLookup } from './channel-mail'
import type { ChannelPeers } from './channel-peers'
import { channelPromptText } from './channel-routing'
import { readStamp } from './channel-status'

export type ChannelMessage = {
  id: string
  time: number
  kind: 'user' | 'assistant' | 'failure' | 'attention' | 'mail'
  sender?: ChannelMember
  text: string
  typist?: PersonTypist
  turnId?: string
  reply?: ReplyDetails
}

export type ChannelHistory = {
  peers: ChannelPeers
  revision: string
  messages: ChannelMessage[]
  prompt?: string
  failed?: boolean
}

export function projectChannelHistory(
  channel: AgentChannel,
  member: ChannelMember,
  { items, submissions, latestTurn, hasOlder }: AgentSessionHistoryPage,
  status: AgentSessionStatusSummary,
  peer?: ChannelPeerLookup
) {
  const returned = agentJournalCardReturnedItemIds(submissions)
  const turns = new Map<string, ChannelMessage>()
  const messages: ChannelMessage[] = []
  const running = new Set<string>()
  const replyVisibility = new Map<string, boolean>()
  const privateTurns = new Set<string>()
  const joinedTurn = new Map<string, string>()
  for (const submission of submissions) {
    if (submission.answeredInTurn) {
      joinedTurn.set(
        agentJournalSubmissionKey(submission.clientMessageId),
        submission.answeredInTurn.turnItemId
      )
    }
  }
  const showReply = (id: string) => !privateTurns.has(id) && (replyVisibility.get(id) ?? !hasOlder)
  const asyncQuestion =
    status.awaitsQuestion && !status.awaitsApproval && !status.awaitsBlockingQuestion
      ? newestOpenStructuredAgentSessionAsyncQuestion(items, submissions)
      : undefined
  let prompt: string | undefined
  const mail = new Map<string, ChannelMessage>()
  // A busy turn's opening row may have fallen outside the bounded tail.
  if (latestTurn?.turn.state === 'running') {
    running.add(latestTurn.itemId)
  }
  let fallback = ''
  for (const item of items) {
    const { itemId, body } = item
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    if (readAgentJournalTurn(body)?.state === 'running') {
      running.add(itemId)
    }
    if (body.kind === 'message' && body.role === 'user' && !returned.has(itemId)) {
      const delivery = body.from ? channelMail(channel, member, body, peer) : undefined
      replyVisibility.set(itemId, delivery?.showReply ?? true)
      // A separate mail delivery can steer a turn that started in public.
      if (delivery && !delivery.showReply) {
        const joined = joinedTurn.get(itemId)
        if (joined) {
          privateTurns.add(joined)
        }
        if (item.turnScope?.kind === 'turn') {
          privateTurns.add(item.turnScope.turnItemId)
        }
      }
      for (const message of delivery?.messages ?? []) {
        mail.set(message.id, { ...message, time: item.observedAt, kind: 'mail' })
      }
    }
  }
  for (const item of items) {
    if (!isRootAgentJournalItem(item) || returned.has(item.itemId)) {
      continue
    }
    const { itemId, body, observedAt, turnScope } = item
    const turn = readAgentJournalTurn(body)
    if (turn) {
      replyVisibility.set(itemId, showReply(turn.userItemId ?? fallback))
      fallback = itemId
      continue
    }
    if (body.kind === 'message' && body.from) {
      fallback =
        joinedTurn.get(itemId) ?? (turnScope?.kind === 'turn' ? turnScope.turnItemId : itemId)
      continue
    }
    const turnId = turnScope?.kind === 'turn' ? turnScope.turnItemId : fallback
    const visiblePrompt =
      turnScope?.kind === 'turn' && replyVisibility.get(turnId) && showReply(turnId)
    if (
      visiblePrompt &&
      asyncQuestion?.itemId === itemId &&
      status.awaitsQuestion?.itemId === itemId &&
      asyncQuestion.text === status.awaitsQuestion.text
    ) {
      prompt = asyncQuestion.text
    }
    if (
      visiblePrompt &&
      (body.kind === 'approval' || body.kind === 'question') &&
      body.resolution.state === 'pending'
    ) {
      const { awaitsApproval, awaitsBlockingQuestion } = structuredAgentSessionAwaitedPrompt([item])
      if (
        awaitsApproval &&
        awaitsApproval.tool === status.awaitsApproval?.tool &&
        awaitsApproval.input === status.awaitsApproval.input
      ) {
        prompt = [awaitsApproval.tool, awaitsApproval.input].filter(Boolean).join(' · ')
      }
      const question = status.awaitsBlockingQuestion ?? status.awaitsQuestion
      if (
        question &&
        awaitsBlockingQuestion?.text === question.text &&
        (status.awaitsBlockingQuestion || status.awaitsQuestion?.itemId === itemId)
      ) {
        prompt = awaitsBlockingQuestion.text
      }
    }
    if (body.kind === 'status' && body.failure && showReply(turnId)) {
      messages.push({ id: itemId, time: observedAt, kind: 'failure', text: body.text })
      continue
    }
    if (body.kind !== 'message' || body.command?.idle) {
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
        text: channelPromptText(text),
        typist: personTypistOf(body.typedBy)
      })
    } else if (body.role === 'assistant' && !running.has(turnId) && showReply(turnId)) {
      turns.set(turnId, {
        id: itemId,
        time: body.completedAt ?? observedAt,
        kind: 'assistant',
        turnId,
        text
      })
    }
  }
  return {
    messages: [...messages, ...mail.values(), ...turns.values()].sort((a, b) => a.time - b.time),
    prompt
  }
}

export function historyRevision(status: AgentSessionStatusSummary) {
  return (
    readStamp(status) ??
    JSON.stringify([status.status, status.statusStartedAt, status.latestPrompt])
  )
}

export function ChannelHistoryReader({
  channel,
  peers,
  member,
  status,
  setHistory
}: {
  channel: AgentChannel
  peers: ChannelPeers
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
    function publish(result: Omit<ChannelHistory, 'peers'>) {
      if (!abort.signal.aborted) {
        setHistory((old) => ({ ...old, [key]: { ...result, peers } }))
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
        const { messages, prompt } = projectChannelHistory(
          channel,
          member,
          page,
          status,
          (host) => peers[host]
        )
        const lastReplyId = messages.findLast((message) => message.kind === 'assistant')?.turnId
        if (lastReplyId === undefined) {
          publish({ revision, messages, prompt })
          return
        }
        const details = channelReplyDetails(page, agent, lastReplyId)
        function showReplies(options?: AgentSessionOptionsResult) {
          publish({
            revision,
            prompt,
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
  }, [executionHostId, sessionId, key, revision, setHistory, agent, channel, member, status, peers])
  return null
}
