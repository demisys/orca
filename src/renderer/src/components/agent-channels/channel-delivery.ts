import { isChannelDraftCheckpointed } from '../native-chat/drafts/native-chat-channel-draft'
import { channelDraftScopeKey } from '../native-chat/drafts/native-chat-draft-scope'
import { nativeChatComposerDraftWriteSettled } from '../native-chat/drafts/native-chat-composer-draft-persistence'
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
import {
  ORCHESTRATION_PEER_MAIL_RUNTIME_CAPABILITY as PEER_MAIL,
  ORCHESTRATION_PEER_MAIL_TYPES_RUNTIME_CAPABILITY as PEER_TYPES,
  ORCHESTRATION_PEER_BOT_MAIL_RUNTIME_CAPABILITY as PEER_BOTS
} from '../../../../shared/orchestration/orchestration-runtime-capabilities'
import { runtimeEnvironmentSupportsCapabilities } from '@/runtime/rpc/compatibility/runtime-capability-proof'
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
import { channelPrompt, unroutableReference } from './channel-routing'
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

async function checkMember(
  id: string,
  member: ChannelMember,
  role: 'recipient' | 'reference' | 'peer'
) {
  const target = structuredAgentSessionTargetForHost(member.executionHostId)
  const agent = availableStatus(id, member)?.agent
  if (!target || !agent) {
    return unavailable()
  }
  const sameHost = captureHostCheck(target)
  const permission = () => newChatPermissionModeForSettings(agent, useAppStore.getState().settings)
  const requested = permission()
  const [verdict, [queues, mail, types, bots]] = await Promise.all([
    readStructuredChatHostPermissionVerdict(target, agent, requested),
    target.kind === 'local'
      ? ensureLocalRuntimeCapabilities().then((caps) => [caps?.includes(QUEUE)])
      : runtimeEnvironmentSupportsCapabilities(
          target.environmentId,
          role === 'peer' ? [QUEUE, PEER_MAIL, PEER_TYPES, PEER_BOTS] : [QUEUE]
        )
  ])
  if (verdict.kind === 'unreachable') {
    return unavailable()
  }
  if (verdict.kind !== 'allowed') {
    return hostPermissionRefusedText(`@${member.alias}`, verdict.kind, requested)
  }
  if (role === 'peer' && (!mail || !(types || bots))) {
    return translate(
      'channels.noPeerMail',
      'The host for @{{name}} cannot receive questions from this computer.',
      { name: member.alias }
    )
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
        role === 'recipient' &&
        !queues &&
        ((status.status !== null && status.status !== 'idle') ||
          status.awaitsAnswer ||
          getStructuredAgentSessionPendingSends(member.sessionId, target).some(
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

export function channelRouteError(peer: ChannelMember) {
  return translate(
    'channels.noRoute',
    'A selected agent cannot message @{{name}} from its host. Remove the reference or choose a different recipient.',
    { name: peer.alias }
  )
}

export async function sendChannelDraft(id: string, draft: ChannelDraft) {
  const state = useAppStore.getState()
  const channel = state.agentChannels.find((c) => c.id === id)
  const { recipients, text, references } = draft
  const peers = references ?? []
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
  const invalid = unroutableReference(recipients, peers)
  if (invalid) {
    appStoreActions.setChannelDraft(id, {
      text,
      recipients,
      references,
      error: channelRouteError(invalid)
    })
    return
  }
  const sending = { text, recipients, references, sending: true }
  appStoreActions.setChannelDraft(id, sending)
  const scope = channelDraftScopeKey(id)
  const fail = (error: string) => {
    if (useAppStore.getState().channelDrafts[id] === sending) {
      appStoreActions.setChannelDraft(id, { text, recipients, references, error })
    }
  }
  const notSaved = () =>
    fail(translate('channels.notSaved', 'Could not confirm the saved draft. Nothing was sent.'))
  if (!navigator.locks) {
    notSaved()
    return
  }
  // Do not queue a second window's send behind this one, even if only part of it lands.
  await navigator.locks.request(`orca-send:${scope}`, { ifAvailable: true }, async (lock) => {
    if (!lock) {
      fail(translate('channels.alreadySending', 'Another window is sending this draft.'))
      return
    }
    if (!(await nativeChatComposerDraftWriteSettled(scope))) {
      notSaved()
      return
    }
    if (!(await isChannelDraftCheckpointed(scope, sending).catch(() => false))) {
      await nativeChatComposerDraftWriteSettled(scope)
      notSaved()
      return
    }
    if (useAppStore.getState().channelDrafts[id] !== sending) {
      return
    }
    await deliverChannelDraft(id, sending)
    await nativeChatComposerDraftWriteSettled(scope)
  })
}

async function deliverChannelDraft(id: string, sending: ChannelDraft) {
  const { text, recipients, references } = sending
  const peers = references ?? []
  const [targets, routes] = await Promise.all([
    Promise.all(
      recipients.map((member) => checkMember(id, member, 'recipient').catch(unavailable))
    ),
    Promise.all(
      peers.map((peer) => {
        const crossHost = recipients.some(
          (sender) => sender.executionHostId !== peer.executionHostId
        )
        return checkMember(id, peer, crossHost ? 'peer' : 'reference').catch(unavailable)
      })
    )
  ])
  if (useAppStore.getState().channelDrafts[id] !== sending) {
    return
  }
  // A broadcast must still be safe for every recipient after the slowest host answers.
  for (const checked of [...targets, ...routes]) {
    const error = typeof checked === 'string' ? checked : checked.validate()
    if (error) {
      appStoreActions.setChannelDraft(id, { text, recipients, references, error })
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
          text: channelPrompt(id, member, text.trim(), peers),
          callerKeepsText: true,
          canIssue: (clientMessageId) =>
            checked.validate(clientMessageId) === null &&
            routes.every((route) => typeof route !== 'string' && route.validate() === null),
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
  appStoreActions.setChannelDraft(id, { recipients: sending.recipients, text, references, error })
}
