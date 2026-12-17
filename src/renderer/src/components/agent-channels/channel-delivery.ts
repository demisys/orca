import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { translate } from '@/i18n/i18n'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { sendStructuredAgentSessionMessage } from '../native-chat/session/structured/delivery/structured-agent-session-message-sender'
import type { ChannelDraft } from '@/store/slices/ui/ui-slice-agent-channels'
import { AGENT_SESSION_QUEUED_MESSAGES_RUNTIME_CAPABILITY as QUEUE } from '../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { newChatPermissionModeForSettings } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ChannelMember } from '../../../../shared/agent-session/agent-channels'
import { ensureLocalRuntimeCapabilities } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import {
  readRuntimeHostContact,
  runtimeHostContactRegainedSince
} from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { getRuntimeEnvironmentRegistration } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { readStructuredChatHostPermissionVerdict } from '@/runtime/native-chat/host-capabilities/structured-chat-host-permission'
import { hostPermissionRefusedText } from '@/lib/agent-session/launch/structured-agent-session-launch-permission-notice'
import { getStructuredAgentSessionPendingSends } from '../native-chat/session/structured/delivery/structured-agent-session-pending-sends'
import { hasOpenChat } from './channel-catalog'
import { containsRecipient } from './channel-mentions'
import { liveStatus } from './channel-status'

function availableStatus(id: string, member: ChannelMember) {
  const state = useAppStore.getState()
  const channel = state.agentChannels.find((c) => c.id === id)
  return channel && containsRecipient(channel.members, member) && hasOpenChat(state, member)
    ? liveStatus(member)
    : undefined
}

function unavailable() {
  return translate('channels.unavailable', 'A selected chat is unavailable. Nothing was sent.')
}

function captureHostCheck(target: RuntimeClientTarget) {
  if (target.kind === 'local') {
    return () => true
  }
  const { environmentId } = target
  const registration = getRuntimeEnvironmentRegistration(environmentId)
  const contact = readRuntimeHostContact(environmentId)
  return () =>
    getRuntimeEnvironmentRegistration(environmentId) === registration &&
    !runtimeHostContactRegainedSince(contact, environmentId)
}

async function checkRecipient(id: string, member: ChannelMember) {
  const target = structuredAgentSessionTargetForHost(member.executionHostId)
  const agent = availableStatus(id, member)?.agent
  if (!target || !agent) {
    return unavailable()
  }
  const sameHost = captureHostCheck(target)
  const permission = () => newChatPermissionModeForSettings(agent, useAppStore.getState().settings)
  const requested = permission()
  const [verdict, queues] = await Promise.all([
    readStructuredChatHostPermissionVerdict(target, agent, requested),
    target.kind === 'local'
      ? ensureLocalRuntimeCapabilities().then((caps) => caps?.includes(QUEUE))
      : runtimeEnvironmentSupportsCapability(target.environmentId, QUEUE)
  ])
  if (verdict.kind === 'unreachable') {
    return unavailable()
  }
  if (verdict.kind !== 'allowed') {
    return hostPermissionRefusedText(`@${member.alias}`, verdict.kind, requested)
  }
  return {
    target,
    queues,
    validate(clientMessageId?: string) {
      const status = availableStatus(id, member)
      if (!sameHost() || permission() !== requested || status?.agent !== agent) {
        return unavailable()
      }
      if (
        !queues &&
        ((status.status !== null && status.status !== 'idle') ||
          status.awaitsAnswer ||
          getStructuredAgentSessionPendingSends(member.sessionId).some(
            (pending) => pending.clientMessageId !== clientMessageId
          ))
      ) {
        return translate(
          'channels.cannotQueue',
          '@{{name}} is busy and this host cannot queue messages. Nothing was sent.',
          { name: member.alias }
        )
      }
      return null
    }
  }
}

export async function sendChannelDraft(id: string, draft: ChannelDraft) {
  const state = useAppStore.getState()
  const channel = state.agentChannels.find((c) => c.id === id)
  const { recipients, text } = draft
  if (
    !channel ||
    state.channelDrafts[id] !== draft ||
    draft.sending ||
    !recipients.length ||
    !text.trim() ||
    text.trimStart().startsWith('@')
  ) {
    return
  }
  let sending = { text, recipients, sending: true }
  appStoreActions.setChannelDraft(id, sending)
  const targets = await Promise.all(
    recipients.map((member) => checkRecipient(id, member).catch(unavailable))
  )
  if (useAppStore.getState().channelDrafts[id] !== sending) {
    return
  }
  // A broadcast must still be safe for every recipient after the slowest host answers.
  for (const checked of targets) {
    const error = typeof checked === 'string' ? checked : checked.validate()
    if (error) {
      appStoreActions.setChannelDraft(id, { text, recipients, error })
      return
    }
  }
  const results = await Promise.all(
    recipients.map(async (member, index) => {
      const checked = targets[index]
      if (typeof checked === 'string') {
        return 'returned'
      }
      try {
        const sent = sendStructuredAgentSessionMessage({
          target: checked.target,
          sessionId: member.sessionId,
          text: text.trim(),
          callerKeepsText: true,
          canIssue: (clientMessageId) => checked.validate(clientMessageId) === null,
          delivery: checked.queues ? 'queue-if-active' : undefined
        })
        if (!sent) {
          return 'returned'
        }
        const { outcome, disposition } = await sent.settlement
        if (outcome !== 'recorded') {
          return outcome
        }
        // Checkpoint receipts independently: a slow peer may still be waiting for its fence at quit.
        if (useAppStore.getState().channelDrafts[id] === sending && sending.recipients.length > 1) {
          sending = { ...sending, recipients: sending.recipients.filter((r) => r !== member) }
          appStoreActions.setChannelDraft(id, sending)
        }
        return disposition === 'queued' ? 'queued' : 'recorded'
      } catch {
        return 'unconfirmed'
      }
    })
  )
  if (useAppStore.getState().channelDrafts[id] !== sending) {
    return
  }
  if (results.every((result) => result === 'recorded' || result === 'queued')) {
    const queued = recipients.filter((_, index) => results[index] === 'queued')
    const notice = queued.length
      ? translate('channels.queued', 'Queued for {{names}}', {
          names: queued.map((m) => `@${m.alias}`).join(', ')
        })
      : translate('channels.sent', 'Sent to {{names}}', {
          names: recipients.map((m) => `@${m.alias}`).join(', ')
        })
    appStoreActions.setChannelDraft(id, { recipients: [], text: '', notice })
    return
  }
  const error = results.includes('unconfirmed')
    ? translate(
        'channels.unconfirmed',
        'Delivery uncertain. Check the remaining chats before retrying.'
      )
    : translate(
        'channels.failed',
        'Not sent to the remaining recipients. Check their chats and try again.'
      )
  appStoreActions.setChannelDraft(id, { recipients: sending.recipients, text, error })
}
