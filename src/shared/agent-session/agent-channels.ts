import { parseExecutionHostId, type ExecutionHostId } from '../execution-host/execution-host'

export type ChannelAddress = {
  executionHostId: ExecutionHostId
  worktreeId: string
  sessionId: string
}

export type ChannelMember = ChannelAddress & {
  alias: string
  readStamp?: string
}

export type AgentChannel = {
  id: string
  name: string
  members: ChannelMember[]
}

export function addressKey({ executionHostId, worktreeId, sessionId }: ChannelAddress): string {
  return JSON.stringify([executionHostId, worktreeId, sessionId])
}

export function validChannelAlias(value: string): boolean {
  return /^[\p{L}\p{N}_-]{1,36}$/u.test(value) && value.toLowerCase() !== 'everyone'
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isMember(member: unknown): member is ChannelMember {
  if (!record(member)) {
    return false
  }
  return (
    typeof member.alias === 'string' &&
    validChannelAlias(member.alias) &&
    typeof member.executionHostId === 'string' &&
    parseExecutionHostId(member.executionHostId)?.id === member.executionHostId &&
    typeof member.worktreeId === 'string' &&
    !!member.worktreeId &&
    typeof member.sessionId === 'string' &&
    !!member.sessionId &&
    (member.readStamp === undefined || typeof member.readStamp === 'string')
  )
}

export function isChannelRecipientList(members: unknown): members is ChannelMember[] {
  return (
    Array.isArray(members) &&
    members.every(isMember) &&
    new Set(members.map(addressKey)).size === members.length
  )
}

export function isAgentChannel(channel: unknown): channel is AgentChannel {
  if (!record(channel)) {
    return false
  }
  return (
    typeof channel.id === 'string' &&
    !!channel.id &&
    typeof channel.name === 'string' &&
    !!channel.name.trim() &&
    isChannelRecipientList(channel.members) &&
    new Set(channel.members.map((m) => m.alias.toLowerCase())).size === channel.members.length
  )
}

export type ChannelReadStamps = Record<string, Record<string, string>>

// A read updates one address. Removing a member, not an absent read, retires its mark.
export function mergeChannelReads(
  channels: AgentChannel[],
  existing?: ChannelReadStamps,
  changes?: ChannelReadStamps
): ChannelReadStamps {
  const result: ChannelReadStamps = {}
  for (const { id, members } of channels) {
    const marks: Record<string, string> = {}
    for (const member of members) {
      const key = addressKey(member)
      const stamp = changes?.[id]?.[key] ?? existing?.[id]?.[key]
      if (typeof stamp === 'string') {
        marks[key] = stamp
      }
    }
    if (Object.keys(marks).length) {
      result[id] = marks
    }
  }
  return result
}
