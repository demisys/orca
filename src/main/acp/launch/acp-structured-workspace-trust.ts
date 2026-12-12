import { stat } from 'node:fs/promises'
import {
  applyStructuredChatWorkspaceTrust,
  type StructuredChatWorkspaceTrust
} from '../../agent-launch/trust/agent-workspace-trust-spawn'
import type { StructuredAgentLaunchPartResolver } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import type { AcpLaunchSpec } from './acp-launch-contract'
import type { AcpStructuredLaunch } from './acp-structured-launch-resolution'

/** Trusts the chat's folder for an agent that names `AcpLaunchSpec.workspaceTrust`, at every start:
 *  any of them may create a session. For the part of a launch only, never of a launch read. */
export function withAcpWorkspaceTrust(
  spec: Pick<AcpLaunchSpec, 'workspaceTrust'>,
  part: StructuredAgentLaunchPartResolver<AcpStructuredLaunch>,
  trust: StructuredChatWorkspaceTrust | undefined
): StructuredAgentLaunchPartResolver<AcpStructuredLaunch> {
  const preset = spec.workspaceTrust
  if (!preset || !trust) {
    return part
  }
  return async (basis, identity) => {
    const resolved = await part(basis, identity)
    // As a Claude chat: none for a bot's read-only run; a kept agent is reattached, not started.
    if (basis.readOnly !== null || basis.toolFree || resolved.launch.kept === 'only') {
      return resolved
    }
    const cwd = await basis.launchDirectory()
    try {
      const { location } = basis.record
      const exists = await stat(cwd).then(
        (entry) => entry.isDirectory(),
        () => false
      )
      // A folder that is gone gets no agent, so it keeps no trust either.
      if (exists) {
        await applyStructuredChatWorkspaceTrust(preset, {
          workspacePath: cwd,
          launchEnv: resolved.env,
          wslDistro: location.wslDistro,
          settings: trust.workspaceTrustSettings(),
          repoDecision: trust.workspaceTrustRepoDecision(location)
        })
      }
    } catch (error) {
      console.warn(`[agent-trust] ${preset} chat trust for ${cwd} failed`, error)
    }
    return resolved
  }
}
