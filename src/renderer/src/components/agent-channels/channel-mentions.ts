import { addressKey, type ChannelMember } from '../../../../shared/agent-session/agent-channels'
import type { ChannelDraft } from '@/store/slices/ui/ui-slice-agent-channels'

export function selectedMembers(current: ChannelMember[], added: ChannelMember[]): ChannelMember[] {
  return [...current, ...added.filter((a) => !current.some((m) => addressKey(m) === addressKey(a)))]
}

// Resolve only completed prefixes. Once a mention becomes a chip its address never follows the alias.
export function resolveChannelMentions(
  text: string,
  recipients: ChannelMember[],
  members: ChannelMember[]
): ChannelDraft {
  let rest = text
  let selected = recipients
  while (true) {
    const match = /^\s*@([^\s]+)\s+/.exec(rest)
    if (!match) {
      break
    }
    const alias = match[1].toLowerCase()
    const targets =
      alias === 'everyone' ? members : members.filter((m) => m.alias.toLowerCase() === alias)
    if (!targets.length) {
      break
    }
    selected = selectedMembers(selected, targets)
    rest = rest.slice(match[0].length)
  }
  return { recipients: selected, text: rest }
}

export function containsRecipient(members: ChannelMember[], recipient: ChannelMember): boolean {
  return members.some((m) => m.alias === recipient.alias && addressKey(m) === addressKey(recipient))
}
