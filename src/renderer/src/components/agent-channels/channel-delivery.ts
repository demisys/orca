import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { translate } from '@/i18n/i18n'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { sendStructuredAgentSessionMessage } from '../native-chat/session/structured/delivery/structured-agent-session-message-sender'
import type { ChannelDraft } from '@/store/slices/ui/ui-slice-agent-channels'
import { hasOpenChat } from './channel-catalog'
import { containsRecipient } from './channel-mentions'
import { liveStatus } from './channel-status'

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
  const targets = recipients.map((member) =>
    containsRecipient(channel.members, member) && hasOpenChat(state, member) && liveStatus(member)
      ? structuredAgentSessionTargetForHost(member.executionHostId)
      : null
  )
  if (targets.some((target) => !target)) {
    appStoreActions.setChannelDraft(id, {
      ...draft,
      error: translate('channels.unavailable', 'A selected chat is unavailable. Nothing was sent.')
    })
    return
  }
  const sending = { text, recipients, sending: true }
  appStoreActions.setChannelDraft(id, sending)
  const results = await Promise.all(
    recipients.map(async (member, index) => {
      const target = targets[index]
      if (!target) {
        return 'returned'
      }
      try {
        const sent = sendStructuredAgentSessionMessage({
          target,
          sessionId: member.sessionId,
          text: text.trim(),
          callerKeepsText: true,
          delivery: 'queue-if-active'
        })
        if (!sent) {
          return 'returned'
        }
        const { outcome, disposition } = await sent.settlement
        return outcome === 'recorded' && disposition === 'queued' ? 'queued' : outcome
      } catch {
        return 'unconfirmed'
      }
    })
  )
  if (useAppStore.getState().channelDrafts[id] !== sending) {
    return
  }
  const remaining = recipients.filter(
    (_, index) => results[index] !== 'recorded' && results[index] !== 'queued'
  )
  if (!remaining.length) {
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
  appStoreActions.setChannelDraft(id, { recipients: remaining, text, error })
}
