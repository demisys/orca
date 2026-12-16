import { afterEach, describe, expect, it, vi } from 'vitest'
import { toRelayedWslHostEnvironmentId } from '../../../../../shared/remote-runtime/relay/relayed-wsl-host-id'
import { clearRuntimeCompatibilityCache } from '../compatibility/runtime-compatibility-cache'
import { createCompatibleRuntimeStatusResponse } from '../testing/runtime-compatibility-test-fixture'
import { stubRuntimeEnvironmentBridge } from '../testing/runtime-environment-bridge-fixture'
import { callLayoutApply } from '../../workspace-layout/commands/layout-apply-call'
import { callRuntimeRpc } from './runtime-rpc-call'

const relayedId = toRelayedWslHostEnvironmentId({
  pairedEnvironmentId: 'windows',
  hostEnvironmentId: 'wsl-ubuntu'
})

// Main, after another window's call taught it the host restarted: only the new runtime is accepted.
function stubRelayedHost(
  statusRuntimeIds: string[],
  currentRuntimeId: string,
  layout?: { capableRuntimeId: string; tabs: string[] }
) {
  type Request = {
    method: string
    expectedEnvironmentRuntimeId?: string
    params?: { command: { tabId: string } }
  }
  const sent: Request[] = []
  stubRuntimeEnvironmentBridge({
    call: async (request: Request) => {
      sent.push(request)
      if (request.method === 'status.get') {
        const status = createCompatibleRuntimeStatusResponse(statusRuntimeIds.shift())
        if (layout) {
          status.result.capabilities?.push('layout.intents.v1', 'layout.remoteClient.v1')
          if (status.result.runtimeId === layout.capableRuntimeId) {
            status.result.capabilities?.push('layout.chatDockTerminal.v1')
          }
        }
        return status
      }
      if (
        request.expectedEnvironmentRuntimeId !== undefined &&
        request.expectedEnvironmentRuntimeId !== currentRuntimeId
      ) {
        return {
          id: request.method,
          ok: false,
          error: { code: 'runtime_environment_changed', message: 'changed' }
        }
      }
      if (layout && request.method === 'layout.apply' && request.params) {
        layout.tabs.push(request.params.command.tabId)
      }
      return {
        id: request.method,
        ok: true,
        result: layout ? { ok: true, result: {} } : 'listed',
        _meta: { runtimeId: currentRuntimeId }
      }
    }
  })
  return sent
}

afterEach(() => {
  vi.unstubAllGlobals()
  clearRuntimeCompatibilityCache()
})

describe('a call to a relayed WSL host whose runtime moved', () => {
  it('reads the host’s status once more and retries a call pinned from that status', async () => {
    const sent = stubRelayedHost(['wsl-old', 'wsl-new'], 'wsl-new')
    const target = { kind: 'environment' as const, environmentId: relayedId }
    await expect(
      callRuntimeRpc(target, 'repo.list', undefined, { paramsForStatus: () => undefined })
    ).resolves.toBe('listed')
    expect(sent.map((request) => request.method)).toEqual([
      'status.get',
      'repo.list',
      'status.get',
      'repo.list'
    ])
  })

  it.each(['current', 'legacy', 'replaced'])(
    'only opens a dock on a verified runtime: %s',
    async (host) => {
      const tabs: string[] = []
      const first = host === 'legacy' ? 'legacy' : 'capable'
      const current = host === 'current' ? 'capable' : 'legacy'
      stubRelayedHost([first, current], current, { capableRuntimeId: 'capable', tabs })
      const reply = await new Promise((resolve) =>
        callLayoutApply(
          { kind: 'environment', environmentId: relayedId },
          'wt',
          {
            type: 'createTerminalTab',
            tabId: 'dock',
            leafId: '22222222-2222-4222-8222-222222222222',
            creation: { chatDock: { ownerTabId: 'chat' } }
          },
          resolve
        )
      )
      expect(tabs).toEqual(host === 'current' ? ['dock'] : [])
      expect(reply).toEqual(host === 'current' ? { ok: true, result: {} } : null)
    }
  )

  it('re-reads the status but keeps a caller’s own pin as its fence', async () => {
    const sent = stubRelayedHost(['wsl-old', 'wsl-new'], 'wsl-new')
    const target = { kind: 'environment' as const, environmentId: relayedId }
    await expect(
      callRuntimeRpc(target, 'repo.list', undefined, { expectedEnvironmentRuntimeId: 'wsl-old' })
    ).rejects.toMatchObject({ code: 'runtime_environment_changed' })
    expect(sent.map((request) => request.method)).toEqual(['status.get', 'repo.list', 'status.get'])
  })
})
