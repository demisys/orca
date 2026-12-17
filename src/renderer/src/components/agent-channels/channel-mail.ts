import { isStructuredWorkerHandle } from '../../../../shared/orchestration/workers/structured-worker-handle'
import {
  addressKey,
  type AgentChannel,
  type ChannelMember
} from '../../../../shared/agent-session/agent-channels'
import { parseOrcaSessionAddress } from '../../../../shared/agent-session/identity/orca-session-address'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  orchestrationMailNotice,
  readAgentMessageSource,
  type AgentMessageSender
} from '../../../../shared/agent-session/journal/agent-session-message-source'
import { mailContentRange } from '../../../../shared/agent-session/view/messages/folded-mail-card'
import { collapseRepeatedReplyPrefixes } from '../../../../shared/orchestration/mailbox/reply-subject'
import { pairedLabelParts } from '../../../../shared/orchestration/mailbox/sender-address-name'
import { channelThreadPrefix } from './channel-routing'

export type ChannelPeer = { installationId?: string | null; pairedDeviceId?: string | null }
export type ChannelPeerLookup = (host: ChannelMember['executionHostId']) => ChannelPeer | undefined

function matchesSender(
  sender: AgentMessageSender,
  member: ChannelMember,
  recipient: ChannelMember,
  peer: ChannelPeerLookup
) {
  if (sender.teammate) {
    return false
  }
  if (member.executionHostId === recipient.executionHostId) {
    return (
      !sender.host &&
      !sender.verifiedHostId &&
      !sender.pairedDeviceId &&
      sender.party.orcaSessionId === member.sessionId
    )
  }
  // Only local-to-paired questions and their replies have a verifiable route from this desktop.
  if (member.executionHostId === 'local') {
    if (
      !sender.pairedDeviceId ||
      peer(recipient.executionHostId)?.pairedDeviceId !== sender.pairedDeviceId
    ) {
      return false
    }
  } else if (
    recipient.executionHostId !== 'local' ||
    !sender.verifiedHostId ||
    peer(member.executionHostId)?.installationId !== sender.verifiedHostId
  ) {
    return false
  }
  const { own, suffix } = pairedLabelParts(sender.party.address)
  const session = isStructuredWorkerHandle(own)
    ? sender.peerSessionId
    : parseOrcaSessionAddress(own)
  return !!suffix && session === member.sessionId
}

export function channelMail(
  channel: AgentChannel,
  recipient: ChannelMember,
  body: AgentJournalMessageItem,
  peer: ChannelPeerLookup = () => undefined
) {
  const source = readAgentMessageSource(body.from)
  const notice = orchestrationMailNotice(source)
  const block = body.blocks[0]
  const messages: { id: string; sender: ChannelMember; text: string }[] = []
  if (!notice || block?.type !== 'text') {
    return { messages, showReply: false }
  }
  let onlyReplies = true
  for (const { channelThreadId, messageId, from, content } of notice.messages) {
    if (!channelThreadId || !content) {
      continue
    }
    // A folded notice can contain the same display address from two pairings.
    const candidates = source?.senders.filter((s) => s.party.address === from)
    const sender = candidates?.length === 1 ? candidates[0] : undefined
    if (!sender) {
      continue
    }
    for (const member of channel.members) {
      if (
        addressKey(member) === addressKey(recipient) ||
        !matchesSender(sender, member, recipient, peer)
      ) {
        continue
      }
      const reply = channelThreadId.startsWith(channelThreadPrefix(channel.id, recipient, member))
      if (
        !reply &&
        !channelThreadId.startsWith(channelThreadPrefix(channel.id, member, recipient))
      ) {
        continue
      }
      const subject = mailContentRange(block.text, content.subject)
      const words = mailContentRange(block.text, content.body)
      if (!subject || (content.body && words === null)) {
        continue
      }
      const text = [collapseRepeatedReplyPrefixes(subject), words].filter(Boolean).join('\n')
      messages.push({ id: `mail:${messageId}`, sender: member, text })
      onlyReplies &&= reply
      break
    }
  }
  // A folded turn can also answer private requests. Never show its free-form response here.
  return {
    messages,
    showReply: onlyReplies && messages.length > 0 && messages.length === notice.messages.length
  }
}
