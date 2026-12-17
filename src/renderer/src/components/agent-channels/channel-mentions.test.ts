import { expect, it } from 'vitest'
import type { ChannelMember } from '../../../../shared/agent-session/agent-channels'
import { containsRecipient, resolveChannelMentions } from './channel-mentions'

it('binds mentions once, even when the alias or session ID appears on another host', () => {
  const ios: ChannelMember = {
    alias: 'iOS',
    executionHostId: 'local',
    worktreeId: 'folder:app',
    sessionId: 'review'
  }
  const server: ChannelMember = {
    alias: 'Server',
    executionHostId: 'runtime:build',
    worktreeId: 'folder:app',
    sessionId: 'review'
  }
  const draft = resolveChannelMentions('@ios @everyone Check @Server logs', [], [ios, server])
  expect(draft).toEqual({ recipients: [ios, server], text: 'Check @Server logs' })
  const replacement = { ...server, alias: 'iOS' }
  expect(containsRecipient([replacement], draft.recipients[0])).toBe(false)
  expect(containsRecipient([{ ...ios, sessionId: 'new' }], draft.recipients[0])).toBe(false)
  expect(containsRecipient([{ ...ios, worktreeId: 'folder:other' }], draft.recipients[0])).toBe(
    false
  )
})
