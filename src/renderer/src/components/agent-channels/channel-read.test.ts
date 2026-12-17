import { expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makePersistedUI } from '@/store/slices/ui/ui-slice-test-harness'
import {
  diffPersistedUIWriteFields,
  persistedUIWriteFieldsToWireUpdate
} from '@/store/slices/ui/persisted-ui-write-baseline'
import { markChannelRead } from './channel-status'

it('does not resend stale membership over another window’s changes when marking a chat read', () => {
  vi.stubGlobal('window', { api: { ui: { set: vi.fn().mockResolvedValue(undefined) } } })
  const initial = useAppStore.getState()
  const member = {
    alias: 'iOS',
    executionHostId: 'local',
    worktreeId: 'folder:app',
    sessionId: 'chat'
  } as const
  const second = { ...member, alias: 'Android', sessionId: 'other' }
  const channel = { id: 'one', name: 'Mobile', members: [member, second] }
  const peer = { id: 'two', name: 'Server', members: [] }
  try {
    initial.hydratePersistedUI(makePersistedUI({ agentChannels: [channel] }), 'startup')
    markChannelRead('one', [
      {
        member,
        status: {
          agent: 'claude',
          sessionId: 'chat',
          workspaceId: 'folder:app',
          latestPrompt: '',
          updatedAt: 10,
          status: 'idle'
        }
      }
    ])
    initial.hydratePersistedUI(
      makePersistedUI({
        agentChannels: [channel, peer],
        agentChannelReadStamps: {
          one: { '["local","folder:app","other"]': 'idle:20::' }
        }
      }),
      'sync'
    )
    const state = useAppStore.getState()
    const patch = persistedUIWriteFieldsToWireUpdate(
      diffPersistedUIWriteFields(state, state.persistedUIWriteBaseline!),
      state.persistedUIWriteBaseline
    )
    expect(patch.agentChannels).toBeUndefined()
    expect(state.agentChannelReadStamps.one).toEqual({
      '["local","folder:app","other"]': 'idle:20::',
      '["local","folder:app","chat"]': 'idle:10::'
    })
    expect(patch.agentChannelReadStamps).toEqual({
      one: { '["local","folder:app","chat"]': 'idle:10::' }
    })
    expect(state.agentChannels.map((c) => c.id)).toEqual(['one', 'two'])
  } finally {
    useAppStore.setState(initial, true)
    vi.unstubAllGlobals()
  }
})
