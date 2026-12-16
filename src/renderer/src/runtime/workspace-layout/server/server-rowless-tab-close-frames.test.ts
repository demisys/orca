// Tabs outside session.tabs or the tab bar, through the real server frame sync.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  PublishedTab,
  PublishedWorkspaceLayout
} from '../../../../../shared/workspace-layout/published-layout/workspace-layout-published'
import type { EditorTabView } from '../../../../../shared/editor/views/editor-tab-view-types'
import { LayoutApplyParams } from '../../../../../shared/rpc-contract/workspace-layout/workspace-layout-params'
import { setFrameDrawnServerWorkspaces } from '../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspace-set'
import { resetMirroredTerminalHandlesForTests } from '../../web-session-tabs-sync/terminal-handles/mirrored-terminal-handle-index'
import {
  CAPABLE,
  createFakeLayoutStreams,
  createServerHarness,
  ENV,
  LEAF_ID,
  serverLayout,
  serverTerminalTab,
  settle,
  WT
} from './testing/server-layout-frames.test-fixture'
import { createFakeServerMain } from './testing/server-layout-editor-handover.test-fixture'
import { toHostSessionTabId } from '../../../../../shared/workspace-layout/terminal-surface-id'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { runtimeEnvironmentIdUnlessTwin } from '@/lib/workspace/ownership/resolve-owner'
import type { AppState } from '@/store/types'

type Mocks = {
  streams: ReturnType<typeof createFakeLayoutStreams> | null
  owners: Map<string, string>
  server: ReturnType<typeof createFakeServerMain> | null
  sessionCloses: string[]
  localApplies: unknown[]
}

const mocks = vi.hoisted((): Mocks => ({
  streams: null,
  owners: new Map(),
  server: null,
  sessionCloses: [],
  localApplies: []
}))

vi.mock('../frames/runtime-layout-client', () => ({
  subscribeRuntimeLayout: (
    ...args: Parameters<ReturnType<typeof createFakeLayoutStreams>['subscribe']>
  ) => mocks.streams!.subscribe(...args)
}))

vi.mock('../../web-session-tabs-sync/workspace-selection/mirrored-workspace-owner', () => ({
  mirroredRuntimeEnvironmentIdForWorkspace: (_state: unknown, key: string | null | undefined) =>
    key ? (mocks.owners.get(key) ?? null) : null
}))

vi.mock('../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspaces', () => ({
  resyncMirroredServerWorkspace: async () => {}
}))

// The server's main answers layout.apply sent to it; this desktop's own main holds no server tab.
vi.mock('../../rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: async (
    target: { kind: string },
    method: string,
    params: { command: unknown }
  ) => {
    if (method !== 'layout.apply') {
      return { ok: true }
    }
    if (target.kind === 'environment') {
      const { command } = LayoutApplyParams.parse(params)
      if (command.type === 'renameTabs') {
        throw new Error('Unexpected batched rename')
      }
      return mocks.server!.reply(command)
    }
    mocks.localApplies.push(params.command)
    return { ok: false, code: 'workspace_not_found' }
  }
}))

// A session row or an exact chat dock closes on the host. Unlisted diffs need a layout close.
vi.mock('@/runtime/web-session-tabs-sync/actions/web-runtime-session-tab-lifecycle', () => ({
  closeWebRuntimeSessionTab: async (args: { worktreeId: string; tabId: string }) => {
    mocks.sessionCloses.push(args.tabId)
    const hostTabId = toHostSessionTabId(args.tabId)
    const tab = mocks.server!.layout(args.worktreeId)?.tabs.find((t) => t.id === hostTabId)
    const view = tab?.editorView?.view
    if (!tab || (view?.mode === 'diff' && view.diffSource?.startsWith('combined-'))) {
      return 'unknown-tab'
    }
    return mocks.server!.closeTab(args.worktreeId, hostTabId)
  }
}))

const COMMIT = `${WT}::all-diffs::commit::0123abcd::owner::${encodeURIComponent(ENV)}`
const GRAPH = `${WT}::git-graph`
const UNSTAGED = `editor-diff:${encodeURIComponent(WT)}:${encodeURIComponent(ENV)}:unstaged:a.ts`

function diffTab(
  id: string,
  view: EditorTabView,
  kind: PublishedTab['kind'] = 'diff'
): PublishedTab {
  return {
    id,
    kind,
    entityId: id,
    executionHostId: 'local',
    createdAt: 1,
    customTitle: null,
    color: null,
    editorView: {
      view,
      file: { filePath: '/worktree/a.ts', relativePath: 'a.ts', language: 'typescript' }
    }
  }
}

function layout(): PublishedWorkspaceLayout {
  return serverLayout([
    serverTerminalTab('host-tab-1', LEAF_ID, 'server-pty-1'),
    diffTab(COMMIT, { mode: 'diff', diffSource: 'combined-commit' }),
    diffTab(UNSTAGED, { mode: 'diff', diffSource: 'unstaged' }),
    diffTab(GRAPH, { mode: 'git-graph' }, 'git-graph')
  ])
}

const harness = createServerHarness(mocks)

beforeEach(() => {
  vi.stubGlobal('window', { api: {} })
  mocks.streams = createFakeLayoutStreams()
  mocks.server = createFakeServerMain(mocks.streams, { [WT]: layout() })
  mocks.owners.clear()
  mocks.sessionCloses.length = 0
  mocks.localApplies.length = 0
  setFrameDrawnServerWorkspaces(ENV, new Set())
  resetMirroredTerminalHandlesForTests()
})

afterEach(() => {
  harness.uninstallAll()
  setFrameDrawnServerWorkspaces(ENV, new Set())
  resetMirroredTerminalHandlesForTests()
  vi.unstubAllGlobals()
})

async function drawn(server = CAPABLE) {
  const store = harness.mirroredStore()
  harness.setServers(store, [server])
  const executionHostId = toRuntimeExecutionHostId(ENV)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: catalog rows trimmed to the fields the owner resolution reads.
  store.setState({
    repos: [{ id: 'repo', path: '/worktree', executionHostId }],
    worktreesByRepo: { repo: [{ id: WT, repoId: 'repo', path: '/worktree', executionHostId }] }
  } as unknown as Partial<AppState>)
  expect(runtimeEnvironmentIdUnlessTwin(store.getState(), WT)).toBe(ENV)
  harness.install(store)
  mocks.server!.connect(mocks.streams!.openTo(ENV))
  await settle()
  const ids = () => (store.getState().unifiedTabsByWorktree[WT] ?? []).map((tab) => tab.id)
  expect(ids()).toEqual(expect.arrayContaining([COMMIT, UNSTAGED, GRAPH]))
  return { store, ids }
}

const serverIds = () => mocks.server!.layout(WT)!.tabs.map((tab) => tab.id)

describe('closing a rowless tab on a frame-drawn server workspace (#68892)', () => {
  it('closes a whole-commit diff with x on the server layout, without session.tabs.close', async () => {
    const { store, ids } = await drawn()
    store.getState().closeUnifiedTab(COMMIT)
    await vi.waitFor(() => expect(serverIds()).not.toContain(COMMIT))
    await settle()
    expect(ids()).not.toContain(COMMIT)
    expect(mocks.server!.sent).toEqual([
      expect.objectContaining({ type: 'closeTabs', tabIds: [COMMIT] })
    ])
    expect(mocks.sessionCloses).toEqual([])
    expect(mocks.localApplies).toEqual([])
  })

  // Close Others / Close All / Close to the Right: a rowless tab waits on the server's answer,
  // and its frame redraws the workspace before a retirement held behind it would run.
  it.each([
    ['a whole-commit diff', COMMIT],
    ['a Git Graph tab', GRAPH]
  ])('bulk-closes %s and a single-file diff on the server', async (_name, rowless) => {
    const { store, ids } = await drawn()
    mocks.server!.answer = 'pending'
    store.getState().closeUnifiedTabs([rowless, UNSTAGED])
    // The row tab's host close goes now, as it did before any close waited on the server.
    await vi.waitFor(() => expect(mocks.sessionCloses).toEqual([UNSTAGED]))
    mocks.server!.release()
    await vi.waitFor(() => expect(serverIds()).not.toContain(rowless))
    expect(serverIds()).not.toContain(UNSTAGED)
    await settle()
    expect(ids()).not.toContain(rowless)
    expect(ids()).not.toContain(UNSTAGED)
    expect(mocks.server!.sent).toEqual([
      expect.objectContaining({ type: 'closeTabs', tabIds: [rowless] })
    ])
    expect(mocks.sessionCloses).toEqual([UNSTAGED])
    expect(mocks.localApplies).toEqual([])
  })

  it.each([
    ['a whole-commit diff', COMMIT],
    ['a Git Graph tab', GRAPH]
  ])(
    'retires %s once the server answers its bulk close: a reopen record, its content released',
    async (_name, rowless) => {
      const { store } = await drawn()
      const reopenIds = () =>
        (store.getState().recentlyClosedEditorTabsByWorktree[WT] ?? []).map((e) => e.reopenId)
      const openFileIds = () => store.getState().openFiles.map((file) => file.id)
      expect(openFileIds()).toContain(rowless)
      mocks.server!.answer = 'pending'
      store.getState().closeUnifiedTabs([rowless, UNSTAGED])
      await settle()
      // Still waiting on the server: the tab is drawn, so nothing of it is retired yet.
      expect(reopenIds()).not.toContain(rowless)
      expect(openFileIds()).toContain(rowless)
      mocks.server!.release()
      await vi.waitFor(() => expect(reopenIds()).toContain(rowless))
      expect(openFileIds()).not.toContain(rowless)
      expect(reopenIds()).toContain(UNSTAGED)
    }
  )
})

const DOCK_SERVER = { ...CAPABLE, extraCapabilities: ['layout.chatDockTerminal.v1'] }

it('leaves no terminal on a layout server that would strip chatDock', async () => {
  const { store } = await drawn()
  const before = serverIds()
  const dock = await store.getState().createChatDockTerminal(WT, 'web-terminal-host-tab-1')
  await settle()
  expect(serverIds()).toEqual(before)
  expect(store.getState().tabsByWorktree[WT]?.map((tab) => tab.id)).toEqual([
    'web-terminal-host-tab-1'
  ])
  expect(dock).toBeNull()
})

it('reopens a restored dock named by session ID from its structured tab', async () => {
  const { store } = await drawn(DOCK_SERVER)
  const server = mocks.server!
  await server.reply({
    type: 'openAgentSessionTab',
    workspace: WT,
    tabId: 'chat',
    sessionId: 'session',
    agent: 'claude',
    groupId: 'host-group-1'
  })
  const snapshot = server.layout(WT)!
  const dock = serverTerminalTab('dock', '22222222-2222-4222-8222-222222222222', 'shell')
  dock.terminal!.chatDock = { ownerTabId: 'session' }
  server.change(WT, { ...snapshot, tabs: [...snapshot.tabs, dock] })
  await settle()
  const reopened = await store.getState().createChatDockTerminal(WT, 'chat')
  expect(reopened?.id).toBe('web-terminal-dock')
  expect(serverIds()).toEqual([...snapshot.tabs.map((tab) => tab.id), 'dock'])
})

it('keeps a chat shell on one server pane outside the tab bar across a delayed create', async () => {
  const { store, ids } = await drawn(DOCK_SERVER)
  const before = ids()
  const chat = 'web-terminal-host-tab-1'
  const server = mocks.server!
  server.answer = 'pending'
  const first = store.getState().createChatDockTerminal(WT, chat)
  const second = store.getState().createChatDockTerminal(WT, chat)
  const pending = store.getState().tabsByWorktree[WT]?.map((tab) => tab.id)
  server.release()
  await settle()

  const layout = server.layout(WT)!
  const docks = layout.tabs.filter((tab) => tab.terminal?.chatDock)
  expect(docks.map((tab) => tab.terminal?.chatDock)).toEqual([{ ownerTabId: 'host-tab-1' }])
  expect(pending).toEqual([chat])
  const dock = docks[0]!
  const desktopId = `web-terminal-${dock.id}`
  const state = store.getState()
  expect(state.tabsByWorktree[WT]?.filter((tab) => tab.chatDock)).toMatchObject([
    { id: desktopId, chatDock: { ownerTabId: chat } }
  ])
  expect(state.terminalLayoutsByTabId[desktopId]?.root).toEqual(dock.terminal!.root)
  expect((await first)?.id).toBe(desktopId)
  expect((await second)?.id).toBe(desktopId)
  expect(ids()).toEqual(before)
})

it('retires a remote shell even if its owner closes before the create frame arrives', async () => {
  const { store } = await drawn(DOCK_SERVER)
  const before = serverIds().filter((id) => id !== 'host-tab-1')
  const chat = 'web-terminal-host-tab-1'
  const server = mocks.server!
  server.answer = 'pending'
  const creation = store.getState().createChatDockTerminal(WT, chat)
  store.getState().closeTab(chat, { reason: 'user', remoteCloseOwnedByHost: true })
  server.closeTab(WT, 'host-tab-1')
  server.release()
  await creation
  await settle()
  expect(serverIds()).toEqual(before)
})
