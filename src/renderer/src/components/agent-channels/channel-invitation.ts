import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import {
  addressKey,
  validChannelAlias,
  type AgentChannel,
  type ChannelMember
} from '../../../../shared/agent-session/agent-channels'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { startStructuredAgentLaunch } from '@/lib/agent-session/launch/structured-agent-session-launch'
import { openStructuredAgentSessionProvisionalTab } from '@/lib/agent-session/launch/structured-agent-session-launch-surface'
import { afterPendingTab } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store'
import {
  channelWorkspaces,
  hasOpenChat,
  workspaceKey,
  type ChannelChat,
  type ChannelWorkspace
} from './channel-catalog'
import { liveStatus, readStamp } from './channel-status'

export function aliasAvailable(channel: AgentChannel, alias: string) {
  return (
    validChannelAlias(alias) &&
    !channel.members.some((m) => m.alias.toLowerCase() === alias.toLowerCase())
  )
}

type Invitation = { workspace: ChannelWorkspace; agent: TuiAgent } | { chat: ChannelChat }

export async function addChannelMember(
  channelId: string,
  alias: string,
  invitation: Invitation
): Promise<'added' | 'not-opened' | 'changed'> {
  let member: ChannelMember
  if ('workspace' in invitation) {
    const { workspace, agent } = invitation
    const { executionHostId, worktreeId } = workspace
    const request = startStructuredAgentLaunch(worktreeId, agent, {
      executionHostId,
      activate: false,
      requestId: createNonSecureContextUuid(),
      beforeCreate: () => {
        const state = useAppStore.getState()
        return (
          channelWorkspaces(state).has(workspaceKey(workspace)) &&
          state.agentChannels.some((c) => c.id === channelId && aliasAvailable(c, alias))
        )
      }
    })
    const receipt = await request.launchResult
    if (request.executionHostId !== executionHostId || receipt.sessionId !== request.sessionId) {
      throw new Error('Unexpected session in launch receipt')
    }
    member = { executionHostId, worktreeId, sessionId: receipt.sessionId, alias }
    const tab = openStructuredAgentSessionProvisionalTab({ ...member, agent, activate: false })
    const shown = await new Promise<string | null>((resolve) => afterPendingTab(tab.id, resolve))
    if (!shown || !hasOpenChat(useAppStore.getState(), member)) {
      return 'not-opened'
    }
  } else {
    const { chat } = invitation
    if (!hasOpenChat(useAppStore.getState(), chat)) {
      throw new Error('Chat no longer open')
    }
    const { executionHostId, worktreeId, sessionId } = chat
    member = {
      executionHostId,
      worktreeId,
      sessionId,
      alias,
      readStamp: readStamp(liveStatus(chat))
    }
  }
  const latest = useAppStore.getState().agentChannels.find((c) => c.id === channelId)
  if (
    !latest ||
    !aliasAvailable(latest, alias) ||
    latest.members.some((m) => addressKey(m) === addressKey(member))
  ) {
    return 'changed'
  }
  appStoreActions.updateAgentChannels((list) =>
    list.map((c) => (c.id === channelId ? { ...c, members: [...c.members, member] } : c))
  )
  return 'added'
}
