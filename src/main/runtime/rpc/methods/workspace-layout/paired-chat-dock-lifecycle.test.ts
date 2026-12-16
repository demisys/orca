import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  persisted,
  wsId
} from '../../../../../shared/window-ownership/window-ownership.test-fixture'
import {
  LEAF_A,
  LEAF_B,
  PTY_A,
  PTY_B,
  REPO,
  TAB_ID,
  WORKTREE_ID as WS,
  setupMainOwnedWorkspace
} from '../../../terminal/layout/main-owned-workspace-runtime-fixture'
import { eraseRpcMethods, type RpcContext } from '../../core'
import { SESSION_TAB_CLOSE_METHODS } from '../session-tabs/session-tab-close-methods'
import { TERMINAL_LIFECYCLE_METHODS } from '../terminal/terminal-lifecycle-methods'
import { LAYOUT_APPLY_METHODS } from './workspace-layout'

const apply = eraseRpcMethods(LAYOUT_APPLY_METHODS).find(
  (method) => method.name === 'layout.apply'
)!
const close = eraseRpcMethods(SESSION_TAB_CLOSE_METHODS).find(
  (method) => method.name === 'session.tabs.close'
)!
const ApplyReply = z.looseObject({ ok: z.boolean() })

function pairedLayout(runtime: RpcContext['runtime'], pairedDeviceId = 'dev-1') {
  const context: RpcContext = { runtime, pairedDeviceId, clientKind: 'runtime' }
  return async (command: Record<string, unknown>) => {
    const params = apply.params!.parse({ command: { ...command, workspace: WS } })
    return ApplyReply.parse(await apply.handler(params, context))
  }
}

function createDock(ownerTabId: string, tabId = 'dock', leafId = LEAF_B) {
  return { type: 'createChatDockTerminal', tabId, leafId, creation: { chatDock: { ownerTabId } } }
}

function holdDockStop(runtime: RpcContext['runtime'], live: Set<string>) {
  const stopping = Promise.withResolvers<string>()
  const resume = Promise.withResolvers<boolean>()
  runtime.setPtyController({
    write: () => true,
    getForegroundProcess: async () => null,
    kill: (id) => live.delete(id),
    stopAndWait: async (id) => {
      if (id !== PTY_B) {
        return live.delete(id)
      }
      stopping.resolve(id)
      return resume.promise
    }
  })
  return { stopping: stopping.promise, resume: resume.resolve }
}

function restoreLegacyOwner(fixture: Awaited<ReturnType<typeof setupMainOwnedWorkspace>>) {
  fixture.runtime.setWorkspaceSessionForWorktree(WS, {
    ...fixture.session(),
    unifiedTabs: {
      [WS]: [
        {
          id: 'unified',
          entityId: TAB_ID,
          worktreeId: WS,
          groupId: 'g',
          contentType: 'terminal',
          label: 'Chat',
          customLabel: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    },
    tabGroups: {
      [WS]: [{ id: 'g', worktreeId: WS, activeTabId: 'unified', tabOrder: ['unified'] }]
    }
  })
}

const openChat = {
  type: 'openAgentSessionTab',
  tabId: 'chat',
  sessionId: 'session',
  agent: 'claude'
}

const create = eraseRpcMethods(TERMINAL_LIFECYCLE_METHODS).find(
  (method) => method.name === 'terminal.create'
)!
const worktree = `id:${WS}`

async function setupWindowDock() {
  const fixture = await setupMainOwnedWorkspace()
  restoreLegacyOwner(fixture)
  const { runtime, bindPane, stopped } = fixture
  vi.spyOn(runtime, 'resolveTerminalWorkspaceLaunchScope').mockResolvedValue({
    id: WS,
    path: REPO.path,
    connectionId: null,
    repo: null,
    folderWorkspace: null
  })
  runtime.setPtyController({
    spawn: async ({ tabId, leafId }) => {
      const id = `pty-${tabId}`
      bindPane(tabId!, leafId!, id)
      return { id }
    },
    write: () => true,
    kill: () => true,
    stopAndWait: async (id) => {
      stopped.push(id)
      return true
    },
    getForegroundProcess: async () => null
  })
  function openDock(ownerTabId: string, windowKey = 'main') {
    const proposed = { tabId: 'proposed', leafId: '33333333-3333-4333-8333-333333333333' }
    const params = create.params!.parse({
      worktree,
      windowTab: true,
      ...proposed,
      windowTabCreate: {
        type: 'createTerminalTab',
        workspace: WS,
        ...proposed,
        creation: { chatDock: { ownerTabId } }
      }
    })
    return create.handler(params, {
      runtime,
      windowKey,
      caller: { kind: 'desktop' },
      clientKind: 'runtime'
    })
  }
  return { ...fixture, openDock }
}

describe('paired chat terminal lifecycle', () => {
  it('allows only a paired desktop to retire an unlisted dock by its exact id', async () => {
    const { runtime, session, bindPane, stopped } = await setupMainOwnedWorkspace()
    const context: RpcContext = { runtime, pairedDeviceId: 'dev-1', clientKind: 'runtime' }
    const send = pairedLayout(runtime)
    expect((await send(openChat)).ok).toBe(true)
    expect((await send(createDock('chat'))).ok).toBe(true)
    bindPane('dock', LEAF_B, PTY_B)
    runtime.registerPty(PTY_B, WS, null, { tabId: 'dock', leafId: LEAF_B })
    const params = { worktree: `id:${WS}`, tabId: 'dock', reason: 'user' }
    const request = async (fields: Record<string, unknown>, caller = context) =>
      close.handler(close.params!.parse({ ...params, ...fields }), caller)

    // This client lacks structured-chat support. The dock must not grant access to its owner.
    await expect(request({ tabId: 'agent-session:session' })).rejects.toThrow('tab_not_found')
    await expect(request({}, { ...context, clientKind: 'mobile' })).rejects.toThrow('tab_not_found')
    await expect(request({}, { runtime, clientKind: 'runtime' })).rejects.toThrow('tab_not_found')
    await expect(request({ reason: undefined })).rejects.toThrow('tab_not_found')
    await expect(request({ terminal: 'stale' })).rejects.toThrow('tab_not_found')
    await expect(request({ tabId: `dock::${LEAF_B}` })).rejects.toThrow('tab_not_found')
    expect(stopped).toEqual([])
    expect(await request({})).toMatchObject({ closed: true, retirementConfirmed: true })
    expect(session().tabsByWorktree[WS]?.map((tab) => tab.id)).toEqual([TAB_ID])
    expect(stopped).toEqual([PTY_B])
  })

  it('joins two desktop creates for the same chat before either sees a frame', async () => {
    const { runtime, session } = await setupMainOwnedWorkspace()
    const first = pairedLayout(runtime)
    const second = pairedLayout(runtime, 'dev-2')
    expect((await first(openChat)).ok).toBe(true)
    const replies = await Promise.all([
      first(createDock('session')),
      second(createDock('chat', 'other', '33333333-3333-4333-8333-333333333333'))
    ])
    expect(session().tabsByWorktree[WS]?.map((tab) => tab.id)).toEqual([TAB_ID, 'dock'])
    expect(session().tabsByWorktree[WS]?.find((tab) => tab.id === 'dock')?.chatDock).toEqual({
      ownerTabId: 'chat'
    })
    for (const reply of replies) {
      expect(reply).toMatchObject({ ok: true, result: { tabId: 'dock' } })
    }
  })

  it('does not start the window’s proposed pane when a paired create wins the dock', async () => {
    const { runtime, session, openDock } = await setupWindowDock()
    const [paired, local] = await Promise.all([
      pairedLayout(runtime)(createDock('unified')),
      openDock(TAB_ID)
    ])
    expect(paired).toMatchObject({ ok: true, result: { tabId: 'dock' } })
    const attached = await create.handler(
      create.params!.parse({ worktree, tabId: 'dock', leafId: LEAF_B }),
      { runtime, pairedDeviceId: 'dev-1', clientKind: 'runtime' }
    )
    expect(attached).toMatchObject({ terminal: { ptyId: 'pty-dock' } })
    expect(session().tabsByWorktree[WS]?.map((tab) => tab.id)).toEqual([TAB_ID, 'dock'])
    expect(local).toMatchObject({ refused: 'tab_exists' })
  })

  it('limits one-call dock starts to the window’s own chat group', async () => {
    const { runtime, session, stopped, openDock } = await setupWindowDock()
    const send = pairedLayout(runtime)
    expect((await send(openChat)).ok).toBe(true)
    const split = await send({
      type: 'splitGroup',
      tabId: 'chat',
      besideGroupId: 'g',
      direction: 'right'
    })
    expect(split.ok).toBe(true)
    const groupId = session().tabGroups![WS]!.find((group) => group.tabOrder.includes('chat'))!.id
    await runtime.windowOwnership.beginRestore(
      Promise.resolve([
        persisted('detached', 'tab', [
          { kind: 'group', hostId: 'local', workspaceKey: WS, groupId }
        ])
      ])
    )
    const { groups } = runtime.windowOwnership
    expect(groups.ownerOfTab(wsId(WS), 'chat')).toBe('detached')
    expect(await openDock(TAB_ID, 'detached')).toMatchObject({ refused: 'tab_not_found' })
    expect(await openDock('chat', 'detached')).toMatchObject({
      terminal: { ptyId: 'pty-proposed' }
    })
    expect(session().tabsByWorktree[WS]?.map((tab) => tab.id)).toEqual([TAB_ID, 'proposed'])
    expect(groups.ownerOfPty(PTY_A)).toBe('main')
    expect(groups.ownerOfPty('pty-proposed')).toBe('detached')
    expect(groups.ownerOfTab(wsId(WS), 'proposed')).toBe('detached')
    await runtime.windowOwnership.release('detached')
    expect(groups.ownerOfPty('pty-proposed')).toBe('main')
    expect((await send({ type: 'closeTabs', tabIds: ['chat'] })).ok).toBe(true)
    expect(session().tabsByWorktree[WS]?.map((tab) => tab.id)).toEqual([TAB_ID])
    expect(stopped).toEqual(['pty-proposed'])
  })

  it('refuses a dock when another desktop closed its owner first', async () => {
    const { runtime, session } = await setupMainOwnedWorkspace()
    const first = pairedLayout(runtime)
    expect((await first(openChat)).ok).toBe(true)
    const [closed, late] = await Promise.all([
      first({ type: 'closeTabs', tabIds: ['chat'] }),
      pairedLayout(runtime, 'dev-2')(createDock('chat'))
    ])
    expect(closed).toMatchObject({ ok: true, result: { closed: ['chat'] } })
    expect(late).toMatchObject({ ok: false, code: 'tab_not_found' })
    expect(session().tabsByWorktree[WS]?.map((tab) => tab.id)).toEqual([TAB_ID])
  })

  it.each(['structured', 'terminal'])(
    'retires a %s chat’s dock even if only the owner close arrives',
    async (kind) => {
      const { runtime, session, bindPane, stopped } = await setupMainOwnedWorkspace()
      const send = pairedLayout(runtime)
      if (kind === 'structured') {
        expect((await send(openChat)).ok).toBe(true)
      }
      expect((await send(createDock(kind === 'structured' ? 'session' : TAB_ID))).ok).toBe(true)
      bindPane('dock', LEAF_B, PTY_B)
      runtime.registerPty(PTY_B, WS, null, { tabId: 'dock', leafId: LEAF_B })
      if (kind === 'structured') {
        expect(await send({ type: 'closeTabs', tabIds: ['chat'] })).toMatchObject({ ok: true })
      } else {
        const params = close.params!.parse({ worktree: `id:${WS}`, tabId: TAB_ID, reason: 'user' })
        expect(
          await close.handler(params, { runtime, pairedDeviceId: 'dev-2', clientKind: 'runtime' })
        ).toMatchObject({ closed: true })
      }
      expect(session().tabsByWorktree[WS]?.map((tab) => tab.id) ?? []).toEqual(
        kind === 'structured' ? [TAB_ID] : []
      )
      expect(session().terminalLayoutsByTabId.dock).toBeUndefined()
      expect(stopped.sort()).toEqual(kind === 'structured' ? [PTY_B] : [PTY_A, PTY_B])
    }
  )

  it.each([
    { pty: 'pty-c', registered: true },
    { pty: 'pty-c', registered: false },
    { pty: 'ssh:host@@pty-c', registered: false }
  ])(
    'spares adopted dock PTYs during a pending stop and fallback kill ($pty, registered: $registered)',
    async ({ pty, registered }) => {
      const { runtime, bindPane, session } = await setupMainOwnedWorkspace()
      const send = pairedLayout(runtime)
      expect((await send(createDock(TAB_ID))).ok).toBe(true)
      const other = '33333333-3333-4333-8333-333333333333'
      expect(
        (
          await runtime.applyLayoutCommand({
            type: 'splitPane',
            workspace: WS,
            tabId: 'dock',
            leafId: LEAF_B,
            newLeafId: other,
            direction: 'vertical'
          })
        ).ok
      ).toBe(true)
      const panes = [
        [LEAF_B, PTY_B],
        [other, pty]
      ] as const
      for (const [leafId, ptyId] of panes) {
        bindPane('dock', leafId, ptyId)
        if (registered || ptyId === PTY_B) {
          runtime.registerPty(ptyId, WS, null, {
            tabId: 'dock',
            leafId,
            incarnationId: `run-${ptyId}`
          })
        }
      }
      const live = new Set<string>([PTY_B, pty])
      const { stopping, resume } = holdDockStop(runtime, live)
      const closing = runtime.closeChatDockTerminalInMainLayout(WS, 'dock')
      try {
        expect(await Promise.race([stopping, closing.then(() => null)])).toBe(PTY_B)
        for (const [leafId, ptyId] of panes) {
          const tabId = `new-${leafId}`
          await runtime.applyLayoutCommand({
            type: 'createTerminalTab',
            workspace: WS,
            tabId,
            leafId,
            adopt: { ptyId, incarnationId: `run-${ptyId}` }
          })
          expect(session().terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId?.[leafId]).toBe(ptyId)
        }
      } finally {
        resume(false)
        await closing
      }
      expect([...live]).toEqual([PTY_B, pty])
      expect(runtime.isPtyStopRequested(PTY_B)).toBe(false)
    }
  )

  it.each(['paired', 'handle'])(
    'retires a restored terminal and its dock on %s close when tab and terminal IDs differ',
    async (via) => {
      const fixture = await setupMainOwnedWorkspace()
      const { runtime, bindPane, handleOf, session, stopped } = fixture
      restoreLegacyOwner(fixture)
      expect((await pairedLayout(runtime)(createDock('unified'))).ok).toBe(true)
      bindPane('dock', LEAF_B, PTY_B)
      runtime.registerPty(PTY_B, WS, null, { tabId: 'dock', leafId: LEAF_B })
      expect(session().unifiedTabs?.[WS]?.[0]).toMatchObject({ id: 'unified', entityId: TAB_ID })
      if (via === 'paired') {
        const params = close.params!.parse({ worktree: `id:${WS}`, tabId: TAB_ID, reason: 'user' })
        await close.handler(params, { runtime, pairedDeviceId: 'dev-1', clientKind: 'runtime' })
      } else {
        await runtime.closeTerminalTab(handleOf(PTY_A))
      }
      expect({
        remaining: session().tabsByWorktree[WS]?.map((tab) => tab.id) ?? [],
        stopped: stopped.sort()
      }).toEqual({ remaining: [], stopped: [PTY_A, PTY_B] })
      expect(session().unifiedTabs?.[WS] ?? []).toEqual([])
    }
  )

  it('spares the chat PTY adopted while its dock is stopping', async () => {
    const { runtime, bindPane, session } = await setupMainOwnedWorkspace()
    expect((await pairedLayout(runtime)(createDock(TAB_ID))).ok).toBe(true)
    bindPane('dock', LEAF_B, PTY_B)
    runtime.registerPty(PTY_B, WS, null, { tabId: 'dock', leafId: LEAF_B })
    const live = new Set([PTY_A, PTY_B])
    const { stopping, resume } = holdDockStop(runtime, live)
    const params = close.params!.parse({ worktree: `id:${WS}`, tabId: TAB_ID, reason: 'user' })
    const closing = Promise.resolve(
      close.handler(params, { runtime, pairedDeviceId: 'dev-1', clientKind: 'runtime' })
    )
    try {
      expect(await Promise.race([stopping, closing.then(() => null)])).toBe(PTY_B)
      await runtime.applyLayoutCommand({
        type: 'createTerminalTab',
        workspace: WS,
        tabId: 'new-chat',
        leafId: LEAF_A,
        adopt: { ptyId: PTY_A }
      })
      expect(session().terminalLayoutsByTabId['new-chat']?.ptyIdsByLeafId?.[LEAF_A]).toBe(PTY_A)
    } finally {
      resume(false)
      await closing
    }
    expect([...live]).toEqual([PTY_A])
    expect(runtime.isPtyStopRequested(PTY_A)).toBe(false)
  })

  it('retires the dock on the last headless owner exit, not a sibling exit', async () => {
    const { runtime, session, bindPane, stopped } = await setupMainOwnedWorkspace({ split: true })
    const leafId = '33333333-3333-4333-8333-333333333333'
    expect((await pairedLayout(runtime)(createDock(TAB_ID, 'dock', leafId))).ok).toBe(true)
    bindPane('dock', leafId, 'pty-c')
    runtime.registerPty('pty-c', WS, null, { tabId: 'dock', leafId })
    const exit = async (id: string) => {
      runtime.terminalRunFacts.recordInput(id, 'driving', 'exit\r')
      await runtime.onPtyExit(id, 0)
    }
    await exit(PTY_A)
    expect(session().terminalLayoutsByTabId[TAB_ID]?.ptyIdsByLeafId).toEqual({ [LEAF_B]: PTY_B })
    expect(session().terminalLayoutsByTabId.dock?.ptyIdsByLeafId).toEqual({ [leafId]: 'pty-c' })
    expect(stopped).toEqual([])
    await exit(PTY_B)
    expect(session().tabsByWorktree[WS] ?? []).toEqual([])
    expect(session().terminalLayoutsByTabId.dock).toBeUndefined()
    expect(session().closedTerminalTabTombstonesByTabId?.dock?.reason).toBe('cleanup')
    expect(stopped).toEqual(['pty-c'])
  })

  it('stops a shell bound while its dock close is queued', async () => {
    const { runtime, bindPane, stopped } = await setupMainOwnedWorkspace()
    expect((await pairedLayout(runtime)(createDock(TAB_ID))).ok).toBe(true)
    const closing = runtime.closeChatDockTerminalInMainLayout(WS, 'dock')
    bindPane('dock', LEAF_B, PTY_B)
    runtime.registerPty(PTY_B, WS, null, { tabId: 'dock', leafId: LEAF_B })
    await expect(closing).resolves.toMatchObject({ retirementConfirmed: true })
    expect(stopped).toEqual([PTY_B])
  })
})
