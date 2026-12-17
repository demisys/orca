import { addressKey, type ChannelMember } from '../../../../shared/agent-session/agent-channels'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../../../shared/agent-session/identity/orca-session-address'
import { structuredAgentSessionDomainFingerprint } from '../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'

// A reply inherits the original thread; its direction identifies who owes the user a summary.
export function channelThreadPrefix(
  id: string,
  sender: ChannelMember,
  recipient: ChannelMember
): string {
  const digest = structuredAgentSessionDomainFingerprint({
    domain: 'channel-mail',
    sessionId: id,
    fields: { sender: addressKey(sender), recipient: addressKey(recipient) }
  })
  return `channel_${digest.slice(0, 32)}_`
}

function channelMailTarget(sender: ChannelMember, peer: ChannelMember): string | null {
  if (!isOrcaSessionId(peer.sessionId) || !isOrcaSessionId(sender.sessionId)) {
    return null
  }
  const target = `--to ${formatOrcaSessionAddress(peer.sessionId)}`
  if (sender.executionHostId === peer.executionHostId) {
    return sender.sessionId === peer.sessionId ? null : target
  }
  // Environment IDs belong to this Orca, not to a paired agent's own server catalog.
  const host = parseExecutionHostId(peer.executionHostId)
  if (
    sender.executionHostId !== 'local' ||
    host?.kind !== 'runtime' ||
    !/^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(host.environmentId)
  ) {
    return null
  }
  return `${target} --on ${host.environmentId}`
}

export function unroutableReference(recipients: ChannelMember[], references: ChannelMember[]) {
  return references.find((peer) =>
    recipients.some(
      (sender) => addressKey(sender) !== addressKey(peer) && !channelMailTarget(sender, peer)
    )
  )
}

const referenceStart = '\n\n[Orca channel references]\n'
const referenceEnd = '\n[/Orca channel references]'
const guidance =
  'Inline mentions do not forward the prompt. Only contact these agents when requested. Replace ORCA with this session’s ORCA_CLI_COMMAND executable. Keep the exact address and thread ID so the exchange appears in the channel.'
const closing =
  'Ask the recipient to answer with orchestration reply --id using the received message ID. Do not send acknowledgements. Report the outcome to the user. If the CLI is unavailable or delivery fails, say so; do not guess another command or address.'

export function channelPrompt(
  id: string,
  sender: ChannelMember,
  text: string,
  references: ChannelMember[]
): string {
  const routes: string[] = []
  for (const peer of references) {
    if (addressKey(sender) === addressKey(peer)) {
      continue
    }
    const target = channelMailTarget(sender, peer)
    if (!target) {
      throw new Error('No channel mail route')
    }
    const thread =
      channelThreadPrefix(id, sender, peer) + createNonSecureContextUuid().replaceAll('-', '')
    routes.push(
      `@${peer.alias}: ORCA orchestration send ${target} --type question --thread-id ${thread} --subject "<topic>" --body "<message>"`
    )
  }
  if (!routes.length) {
    return text
  }
  return text + referenceStart + [guidance, ...routes, closing].join('\n') + referenceEnd
}

export function channelPromptText(text: string): string {
  const start = text.lastIndexOf(referenceStart)
  return start !== -1 && text.endsWith(referenceEnd) ? text.slice(0, start) : text
}
