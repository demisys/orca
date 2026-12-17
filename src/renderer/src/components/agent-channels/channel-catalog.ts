import { useMemo } from 'react'
import { addressKey, type ChannelAddress } from '../../../../shared/agent-session/agent-channels'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import {
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { StructuredAgentSessionTab } from '../native-chat/pane/routing/native-chat-surface-slots'
import { recordedWorkspaceOwner } from '@/lib/workspace/ownership/recorded-workspace-owner'
import {
  workspaceOwnerKeys,
  type WorktreeRuntimeOwnerState
} from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useShallow } from '@/store/shallow'
import type { AppState } from '@/store/types'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

export type ChannelWorkspace = Pick<ChannelAddress, 'worktreeId' | 'executionHostId'> & {
  label: string
  path: string
  repoId?: string
}
export type ChannelChat = ChannelAddress & { tab: StructuredAgentSessionTab; label: string }

export function chatTitle({ tab }: ChannelChat): string {
  return tab.customLabel || tab.generatedLabel || tab.label
}

export function chatDetail(chat: ChannelChat): string {
  return `${chat.label} · ${chat.sessionId.slice(-8)}`
}

export function workspaceKey({
  worktreeId,
  executionHostId
}: Pick<ChannelAddress, 'worktreeId' | 'executionHostId'>): string {
  return JSON.stringify([executionHostId, worktreeId])
}

function isWorkspaceChat(tab: Tab): tab is StructuredAgentSessionTab {
  return isStructuredTab(tab) && !!tab.entityId && !tab.entityId.startsWith('bot-group-')
}

function chatAddress(
  state: WorktreeRuntimeOwnerState,
  tab: StructuredAgentSessionTab
): ChannelAddress | null {
  const executionHostId = tab.executionHostId ?? recordedWorkspaceOwner(state, tab.worktreeId)
  if (!executionHostId || !structuredAgentSessionTargetForHost(executionHostId)) {
    return null
  }
  return { executionHostId, worktreeId: tab.worktreeId, sessionId: tab.entityId }
}

export function hasOpenChat(
  state: WorktreeRuntimeOwnerState & Pick<AppState, 'unifiedTabsByWorktree'>,
  member: ChannelAddress
): boolean {
  return (
    state.unifiedTabsByWorktree[member.worktreeId]?.some((tab) => {
      if (tab.entityId !== member.sessionId || !isWorkspaceChat(tab)) {
        return false
      }
      const address = chatAddress(state, tab)
      return address && addressKey(address) === addressKey(member)
    }) ?? false
  )
}

type WorkspaceState = Pick<AppState, (typeof workspaceOwnerKeys)[number]>

export function channelWorkspaces(state: WorkspaceState): Map<string, ChannelWorkspace> {
  const workspaces = new Map<string, ChannelWorkspace>()
  function add(
    worktreeId: string,
    executionHostId: ExecutionHostId | null,
    name: string,
    path: string,
    repoId?: string
  ) {
    if (!executionHostId || !structuredAgentSessionTargetForHost(executionHostId)) {
      return
    }
    const host = parseExecutionHostId(executionHostId)
    const hostLabel =
      host?.kind === 'runtime'
        ? (state.runtimeEnvironments.find((env) => env.id === host.environmentId)?.name ??
          executionHostId)
        : undefined
    const workspace = {
      worktreeId,
      executionHostId,
      path,
      repoId,
      label: hostLabel ? `${name} · ${hostLabel}` : name
    }
    workspaces.set(workspaceKey(workspace), workspace)
  }
  for (const trees of Object.values(selectWorktreesByRepo(state))) {
    for (const tree of trees) {
      if (tree.isArchived) {
        continue
      }
      const host = tree.runtimeOwnerEnvironmentId
        ? toRuntimeExecutionHostId(tree.runtimeOwnerEnvironmentId)
        : (tree.hostId ?? recordedWorkspaceOwner(state, tree.id))
      const repo = state.repos.find(
        (r) => r.id === tree.repoId && (!r.executionHostId || r.executionHostId === host)
      )
      const pr =
        tree.linkedPR ?? tree.linkedAzureDevOpsPR ?? tree.linkedBitbucketPR ?? tree.linkedGiteaPR
      const review = pr ? `PR #${pr}` : tree.linkedGitLabMR ? `MR !${tree.linkedGitLabMR}` : null
      const parts = [
        repo?.displayName,
        tree.displayName,
        tree.branch.replace(/^refs\/heads\//, ''),
        review
      ].filter(Boolean)
      add(tree.id, host, [...new Set(parts)].join(' · ') || tree.path, tree.path, tree.repoId)
    }
  }
  for (const folder of selectFolderWorkspaces(state)) {
    if (folder.isArchived) {
      continue
    }
    const key = folderWorkspaceKey(folder.id)
    add(
      key,
      folder.executionHostId ?? recordedWorkspaceOwner(state, key),
      folder.name,
      folder.folderPath
    )
  }
  return workspaces
}

export function useChannelCatalog() {
  const state = useAppStoreFields(workspaceOwnerKeys, (s) => s)
  const tabs = useAppStoreKey(
    'unifiedTabsByWorktree',
    useShallow((groups) => Object.values(groups).flat().filter(isWorkspaceChat))
  )
  return useMemo(() => {
    const workspaces = channelWorkspaces(state)
    const chats = new Map<string, ChannelChat>()
    for (const tab of tabs) {
      const address = chatAddress(state, tab)
      if (!address) {
        continue
      }
      const label =
        workspaces.get(workspaceKey(address))?.label ??
        `${tab.worktreeId} · ${address.executionHostId}`
      chats.set(addressKey(address), { ...address, tab, label })
    }
    return { workspaces, chats }
  }, [state, tabs])
}
export type ChannelCatalog = ReturnType<typeof useChannelCatalog>
