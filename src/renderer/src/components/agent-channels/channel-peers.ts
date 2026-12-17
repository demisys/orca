import { useMemo } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { AppState } from '@/store/types'
import {
  useAppStateView,
  useAppViewExternalStore,
  type AppStateView
} from '@/store/retained-views/app-state-view'
import {
  appRuntimeStatusSubscriptions,
  readRuntimeStatusesForView
} from '@/store/slices/runtime-status/views/runtime-status-owner'
import type { AgentChannel } from '../../../../shared/agent-session/agent-channels'
import type { ChannelPeer } from './channel-mail'
import {
  isRuntimeHostContactRevoked,
  lastVerifiedRuntimeStatus
} from '../../../../shared/remote-runtime/host-status/runtime-host-status'
import { persistedUIValuesEqual } from '../../../../shared/collections/persisted-ui-equality'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'

export type ChannelPeers = Readonly<Record<string, ChannelPeer>>

function channelPeerFeed(
  members: AgentChannel['members'],
  environments: AppState['runtimeEnvironments'],
  view: AppStateView
) {
  const hosts = new Map<string, string>()
  for (const { executionHostId } of members) {
    const host = parseExecutionHostId(executionHostId)
    if (host?.kind === 'runtime') {
      hosts.set(host.environmentId, executionHostId)
    }
  }
  let snapshot: ChannelPeers = {}
  return {
    subscribe(update: () => void) {
      const subscriptions = appRuntimeStatusSubscriptions()
      const stops = [...hosts.keys()].map((id) => subscriptions.subscribeEntry(id, update))
      return () => stops.forEach((stop) => stop())
    },
    getSnapshot() {
      const statuses = readRuntimeStatusesForView(view)
      const peers: Record<string, ChannelPeer> = {}
      for (const [id, host] of hosts) {
        const environment = environments.find((e) => e.id === id)
        const entry = statuses.get(id)
        if (!environment || isRuntimeHostContactRevoked(entry)) {
          continue
        }
        const status = lastVerifiedRuntimeStatus(entry)
        peers[host] = {
          installationId: status?.hostDescriptor?.installationId,
          pairedDeviceId: status?.pairedDeviceId ?? environment.pairedDeviceId
        }
      }
      if (!persistedUIValuesEqual(snapshot, peers)) {
        snapshot = peers
      }
      return snapshot
    }
  }
}

export function useChannelPeers({ members }: AgentChannel): ChannelPeers {
  const environments = useAppStoreKey('runtimeEnvironments')
  const view = useAppStateView()
  const feed = useMemo(
    () => channelPeerFeed(members, environments, view),
    [members, environments, view]
  )
  return useAppViewExternalStore(feed.subscribe, feed.getSnapshot)
}
