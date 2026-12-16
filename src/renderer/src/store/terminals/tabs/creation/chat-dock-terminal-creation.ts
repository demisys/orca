import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import {
  chatDockOwnerIdentity,
  findChatDockOwnerTab,
  isChatDockOwner
} from '../../../../../../shared/workspace-layout/chat-dock-terminal'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import { runtimeEnvironmentIdUnlessTwin } from '@/lib/workspace/ownership/resolve-owner'
import { sendLayoutApply } from '@/runtime/workspace-layout/commands/layout-apply-send'
import { isRemoteClientLayoutWorkspace } from '@/runtime/workspace-layout/server/server-layout-apply-routes'
import { singlePaneLayoutSnapshot } from '../../layout/terminal-single-pane-layout'
import { replaceTabBuckets } from '../../../record-transitions/keyed-record-transitions'
import { applyRecordOperations } from './terminal-companion-record-operations'
import { resolveTerminalCreatedShell } from './terminal-created-shell'
import {
  recordCreatedTerminalTabInLayoutOwner,
  terminalTabCreateCommand
} from './terminal-tab-create-through-layout-owner'
import type { TerminalSlice, TerminalStoreGet, TerminalStoreSet } from '../../terminal-state'
import type { AppState } from '../../../types'

export function findChatDockTerminal(
  tabs: readonly TerminalTab[] | undefined,
  owner: ReturnType<typeof chatDockOwnerIdentity>
): TerminalTab | null {
  return (
    tabs?.find((tab) => tab.chatDock && isChatDockOwner(owner, tab.chatDock.ownerTabId)) ?? null
  )
}

const CHAT_DOCK_TITLE = 'Chat terminal'

const pendingDocks = new Map<string, Promise<void>>()

function createServerDock(
  state: AppState,
  environmentId: string,
  worktreeId: string,
  ownerTabId: string
): Promise<void> {
  const key = JSON.stringify([environmentId, worktreeId, ownerTabId])
  const pending = pendingDocks.get(key)
  if (pending) {
    return pending
  }
  const created = new Promise<void>((resolve) => {
    const done = (): void => resolve()
    const sent = sendLayoutApply(
      state,
      worktreeId,
      {
        type: 'createTerminalTab',
        tabId: createNonSecureContextUuid(),
        leafId: createNonSecureContextUuid(),
        creation: { defaultTitle: CHAT_DOCK_TITLE, chatDock: { ownerTabId } }
      },
      { apply: done, refused: done, asToday: done }
    )
    if (!sent) {
      done()
    }
  }).finally(() => pendingDocks.delete(key))
  pendingDocks.set(key, created)
  return created
}

/** A terminal row without a tab-bar entry: the workspace mounts it and a chat portals it in. */
export function createChatDockTerminalActions(
  set: TerminalStoreSet,
  get: TerminalStoreGet
): Pick<TerminalSlice, 'createChatDockTerminal'> {
  return {
    createChatDockTerminal: async (worktreeId, ownerId) => {
      const state = get()
      const owner = chatDockOwnerIdentity(
        findChatDockOwnerTab(state.unifiedTabsByWorktree[worktreeId], ownerId),
        ownerId
      )
      const existing = findChatDockTerminal(state.tabsByWorktree[worktreeId], owner)
      if (existing) {
        return existing
      }
      const ownerTabId = owner.id
      const environmentId = runtimeEnvironmentIdUnlessTwin(state, worktreeId)
      if (environmentId && isRemoteClientLayoutWorkspace(environmentId, worktreeId)) {
        // Only mount the server's row: an optimistic pane would spawn an ordinary terminal.create.
        await createServerDock(state, environmentId, worktreeId, ownerTabId)
        return findChatDockTerminal(get().tabsByWorktree[worktreeId], owner)
      }
      const { createdShellOverride } = resolveTerminalCreatedShell(
        state,
        worktreeId,
        undefined,
        undefined,
        undefined
      )
      const id = createNonSecureContextUuid()
      const tab: TerminalTab = {
        id,
        ptyId: null,
        worktreeId,
        title: CHAT_DOCK_TITLE,
        defaultTitle: CHAT_DOCK_TITLE,
        customTitle: null,
        color: null,
        sortOrder: (state.tabsByWorktree[worktreeId] ?? []).length,
        createdAt: Date.now(),
        ...(createdShellOverride !== undefined ? { shellOverride: createdShellOverride } : {}),
        chatDock: { ownerTabId }
      }
      set((current) => ({
        tabsByWorktree: replaceTabBuckets(current.tabsByWorktree, [
          [worktreeId, [...(current.tabsByWorktree[worktreeId] ?? []), tab]]
        ]),
        ptyIdsByTabId: applyRecordOperations(current.ptyIdsByTabId, [[id, []]]),
        terminalLayoutsByTabId: applyRecordOperations(current.terminalLayoutsByTabId, [
          [id, singlePaneLayoutSnapshot(createNonSecureContextUuid())]
        ])
      }))
      const drawn = get()
      recordCreatedTerminalTabInLayoutOwner(drawn, terminalTabCreateCommand(drawn, tab), {
        tab,
        store: { getState: get }
      })
      return tab
    }
  }
}
