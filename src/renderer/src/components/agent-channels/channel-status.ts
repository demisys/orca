import { useMemo, useSyncExternalStore } from 'react'
import { appStoreActions } from '@/store/actions'
import type { AgentSessionStatusSummary } from '../../../../shared/agent-session/agent-session-wire'
import {
  addressKey,
  type ChannelAddress,
  type ChannelMember
} from '../../../../shared/agent-session/agent-channels'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'

export function liveStatus(member: ChannelAddress): AgentSessionStatusSummary | undefined {
  const target = structuredAgentSessionTargetForHost(member.executionHostId)
  if (!target) {
    return
  }
  const feed = getStructuredAgentSessionStatusFeed(target)
  const status = feed.getSnapshot().get(member.sessionId)
  if (
    status?.workspaceId === member.worktreeId &&
    status.sessionId === member.sessionId &&
    feed.getSessionObservation(member.sessionId) === 'live'
  ) {
    return status
  }
  return undefined
}

export function readStamp(status?: AgentSessionStatusSummary): string | undefined {
  if (
    !status ||
    (!status.status && !status.awaitsAnswer) ||
    (status.status === 'working' && !status.awaitsAnswer)
  ) {
    return
  }
  return [
    status.status,
    status.statusStartedAt ?? status.updatedAt,
    status.turnOutcome,
    status.awaitsQuestion?.itemId
  ].join(':')
}

export function isUnread(member: ChannelMember, status?: AgentSessionStatusSummary): boolean {
  const stamp = readStamp(status)
  return !!stamp && member.readStamp !== stamp
}

export function markChannelRead(
  id: string,
  rows: { member: ChannelMember; status?: AgentSessionStatusSummary }[]
) {
  const stamps = new Map(
    rows
      .filter((r) => isUnread(r.member, r.status))
      .map((r) => [addressKey(r.member), readStamp(r.status)])
  )
  if (!stamps.size) {
    return
  }
  appStoreActions.updateAgentChannels((channels) =>
    channels.map((c) =>
      c.id !== id
        ? c
        : {
            ...c,
            members: c.members.map((m) => {
              const stamp = stamps.get(addressKey(m))
              return stamp ? { ...m, readStamp: stamp } : m
            })
          }
    )
  )
}

function channelFeed(members: ChannelMember[]) {
  let snapshot = new Map<string, AgentSessionStatusSummary>()
  const getSnapshot = () => {
    let next = snapshot
    for (const member of members) {
      const key = addressKey(member)
      const status = liveStatus(member)
      const previous = snapshot.get(key)
      if (previous === status) {
        continue
      }
      if (
        previous?.status === 'working' &&
        status?.status === 'working' &&
        previous.statusStartedAt === status.statusStartedAt &&
        previous.latestPrompt === status.latestPrompt &&
        previous.awaitsQuestion?.itemId === status.awaitsQuestion?.itemId &&
        previous.awaitsAnswer === status.awaitsAnswer
      ) {
        continue
      }
      if (next === snapshot) {
        next = new Map(snapshot)
      }
      if (status) {
        next.set(key, status)
      } else {
        next.delete(key)
      }
    }
    snapshot = next
    return next
  }
  function subscribe(update: () => void) {
    const stops: (() => void)[] = []
    for (const member of members) {
      const target = structuredAgentSessionTargetForHost(member.executionHostId)
      if (!target) {
        continue
      }
      const feed = getStructuredAgentSessionStatusFeed(target)
      stops.push(feed.subscribeSession(member.sessionId, update), feed.activate())
    }
    return () => stops.forEach((stop) => stop())
  }
  return { getSnapshot, subscribe }
}

export function useChannelStatuses(members: ChannelMember[]) {
  const feed = useMemo(() => channelFeed(members), [members])
  return useSyncExternalStore(feed.subscribe, feed.getSnapshot)
}
