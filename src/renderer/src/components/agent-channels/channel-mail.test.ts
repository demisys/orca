import { expect, it } from 'vitest'
import type { ChannelMember } from '../../../../shared/agent-session/agent-channels'
import { parseOrcaSessionAddress } from '../../../../shared/agent-session/identity/orca-session-address'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { channelMail } from './channel-mail'
import { channelPrompt } from './channel-routing'

it('projects only the addressed channel’s mail out of a mixed delivery, never its shared answer', () => {
  const ios: ChannelMember = {
    alias: 'iOS',
    executionHostId: 'local',
    worktreeId: 'folder:ios',
    sessionId: 'session-ios'
  }
  const android = { ...ios, alias: 'Android', sessionId: 'session-android' }
  const channel = { id: 'mobile', name: 'Mobile', members: [ios, android] }
  const prompt = channelPrompt(channel.id, ios, 'Coordinate with @Android', [android])
  const channelThreadId = prompt.match(/--thread-id (\S+)/)?.[1]
  const address = 'orca_session_id:session-android'
  const party = { address, orcaSessionId: parseOrcaSessionAddress(address), terminalHandle: null }
  const delivery: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'Private note\nReview\nSeven days' }],
    from: {
      kind: 'agent',
      senders: [{ party, name: null }],
      orchestration: {
        message: 'mail-notice',
        mailbox: 'orca_session_id:session-ios',
        dispatchId: null,
        messages: [
          { messageId: 'a', runId: '', from: address, content: { subject: [0, 12] } },
          {
            messageId: 'b',
            runId: '',
            from: address,
            channelThreadId,
            content: { subject: [13, 19], body: [20, 30] }
          }
        ]
      }
    }
  }
  expect(channelMail(channel, ios, delivery)).toEqual({
    messages: [{ id: 'mail:b', sender: android, text: 'Review\nSeven days' }],
    showReply: false
  })
  expect(channelMail({ ...channel, id: 'other' }, ios, delivery).messages).toEqual([])
  expect(
    channelMail(
      { ...channel, members: [ios, { ...android, executionHostId: 'runtime:other' }] },
      ios,
      delivery
    ).messages
  ).toEqual([])
})
