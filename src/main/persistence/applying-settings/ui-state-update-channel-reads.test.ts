import { expect, it } from 'vitest'
import { getDefaultPersistedState } from '../../../shared/orca-profiles/constants'
import { updatePersistedUI } from './ui-state-update'

it('merges independent channel reads that reach the host before either window has synced', () => {
  const state = getDefaultPersistedState('/profile')
  const ios = {
    alias: 'iOS',
    executionHostId: 'local',
    worktreeId: 'folder:app',
    sessionId: 'a'
  } as const
  const android = { ...ios, alias: 'Android', sessionId: 'b' }
  state.ui.agentChannels = [{ id: 'app', name: 'App', members: [ios, android] }]
  const operations = {
    state,
    removeRetainedBlob: () => {},
    setActiveView: () => false,
    getUI: () => state.ui,
    scheduleSave: () => {},
    notifyUIChanged: () => {}
  }
  updatePersistedUI(operations, {
    agentChannelReadStamps: { app: { '["local","folder:app","a"]': 'idle:10::' } }
  })
  updatePersistedUI(operations, {
    agentChannelReadStamps: { app: { '["local","folder:app","b"]': 'idle:20::' } }
  })
  expect(state.ui.agentChannelReadStamps?.app).toEqual({
    '["local","folder:app","a"]': 'idle:10::',
    '["local","folder:app","b"]': 'idle:20::'
  })
})
