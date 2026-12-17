import { expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { projectChannelHistory } from './channel-history'

it('hides the answer and pending question when private mail steers a public turn', () => {
  const member = {
    alias: 'ios',
    worktreeId: 'folder:app',
    executionHostId: 'local',
    sessionId: 'session-ios'
  } as const
  const channel = { id: 'mobile', name: 'Mobile', members: [member] }
  const turnScope = { kind: 'turn', turnItemId: 'turn' } as const
  function item(
    sequence: number,
    itemId: string,
    body: AgentJournalRenderItem['body']
  ): AgentJournalRenderItem {
    return { sequence, itemId, revision: 1, observedAt: sequence, body }
  }
  const opener = item(1, 'start', {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'Plan' }]
  })
  const turn = item(2, 'turn', {
    kind: 'turn',
    turnId: 'provider',
    state: 'completed',
    userItemId: 'start'
  })
  const steer = item(3, agentJournalSubmissionKey('mail'), {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'Private mail' }],
    from: { kind: 'agent', senders: [], orchestration: null }
  })
  const question = item(4, 'question', {
    kind: 'question',
    question: 'Proceed?',
    options: [],
    resolution: { state: 'pending', selectedOptionId: null, resolvedAt: null, resolvedBy: null }
  })
  const reply = item(5, 'reply', {
    kind: 'message',
    role: 'assistant',
    blocks: [{ type: 'text', text: 'Answer' }]
  })
  function project(link?: 'scope' | 'submission') {
    const items = [
      opener,
      turn,
      ...(link ? [{ ...steer, turnScope: link === 'scope' ? turnScope : undefined }] : []),
      { ...question, turnScope },
      { ...reply, turnScope }
    ]
    const { messages, prompt } = projectChannelHistory(
      channel,
      member,
      {
        sessionId: member.sessionId,
        epoch: 'test',
        direction: 'tail',
        hasOlder: false,
        hasNewer: false,
        removedItemIds: [],
        items,
        window: { oldest: null, newest: null, nextCursor: { epoch: 'test', sequence: 5 } },
        submissions:
          link === 'submission'
            ? [
                {
                  clientMessageId: 'mail',
                  fence: 1,
                  payloadFingerprint: 'mail',
                  dispatchState: 'accepted',
                  providerItemId: null,
                  reason: null,
                  submittedAt: 3,
                  resolvedAt: 3,
                  answeredInTurn: { turnItemId: 'turn', via: 'steer' }
                }
              ]
            : []
      },
      {
        sessionId: member.sessionId,
        workspaceId: member.worktreeId,
        agent: 'codex',
        status: 'attention',
        latestPrompt: 'Plan',
        updatedAt: 5,
        awaitsBlockingQuestion: { text: 'Proceed?' }
      }
    )
    return { texts: messages.map((m) => m.text), prompt }
  }
  expect(project()).toEqual({ texts: ['Plan', 'Answer'], prompt: 'Proceed?' })
  expect(project('scope')).toEqual({ texts: ['Plan'], prompt: undefined })
  expect(project('submission')).toEqual({ texts: ['Plan'], prompt: undefined })
})
