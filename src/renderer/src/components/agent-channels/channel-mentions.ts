import { addressKey, type ChannelMember } from '../../../../shared/agent-session/agent-channels'
import { indexCodeSpans } from '../../../../shared/markdown/markdown-plain-delimiters'
import { fencedLines } from '../../../../shared/native-chat/input/composer/native-chat-markdown-lines'
import type { ChannelDraft } from '@/store/slices/ui/ui-slice-agent-channels'

export function selectedMembers(current: ChannelMember[], added: ChannelMember[]): ChannelMember[] {
  return [...current, ...added.filter((a) => !current.some((m) => addressKey(m) === addressKey(a)))]
}

// Resolve only completed prefixes. Once a mention becomes a chip its address never follows the alias.
export function resolveChannelMentions(
  text: string,
  recipients: ChannelMember[],
  members: ChannelMember[],
  previousReferences: ChannelMember[] = []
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
  const names = new Map(members.map((m) => [m.alias.toLowerCase(), m]))
  for (const member of previousReferences) {
    names.set(member.alias.toLowerCase(), member)
  }
  const references: ChannelMember[] = []
  for (const { alias } of inlineMentions(rest)) {
    const member = names.get(alias)
    if (member) {
      references.push(member)
      names.delete(alias)
    }
  }
  return { recipients: selected, text: rest, ...(references.length ? { references } : {}) }
}

export function containsRecipient(members: ChannelMember[], recipient: ChannelMember): boolean {
  return members.some((m) => m.alias === recipient.alias && addressKey(m) === addressKey(recipient))
}

// Only prose tokens are addresses, not email, paths, scoped packages or Markdown code.
function* inlineMentions(text: string) {
  if (!text.includes('@')) {
    return
  }
  const spans = indexCodeSpans(text).entries()
  let span = spans.next().value
  for (const { line, block } of fencedLines(text)) {
    if (block) {
      continue
    }
    for (const match of line.text.matchAll(
      /(?:^|[\s(["'“‘])@([\p{L}\p{N}_-]*)(?=$|[\s)\]"'”’,!?;:，。！？]|\.(?![\p{L}\p{N}]))/gu
    )) {
      const end = line.start + match.index + match[0].length
      const start = end - match[1].length - 1
      while (span && span[1] <= start) {
        span = spans.next().value
      }
      if (!span || start < span[0]) {
        yield { start, end, alias: match[1].toLowerCase() }
      }
    }
  }
}

export function channelReferenceQuery(text: string, caret: number) {
  for (const token of inlineMentions(text)) {
    if (token.end === caret && text.slice(0, token.start).trim()) {
      return token
    }
  }
  return null
}
