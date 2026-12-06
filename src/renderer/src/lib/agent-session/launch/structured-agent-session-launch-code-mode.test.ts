// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanupCreateMessageFixture,
  created,
  createParams,
  mocks,
  resetCreateMessageFixture
} from './structured-agent-session-launch-create-message.test-fixture'
import { startStructuredAgentLaunch } from './structured-agent-session-launch'
import { AGENT_SESSION_CREATE_CLAUDE_CODE_MODE_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'

let restore: (() => void) | undefined
beforeEach(() => {
  restore = resetCreateMessageFixture()
})
afterEach(() => cleanupCreateMessageFixture(restore))

async function launchClaudeInCodeMode(hostTakesCodeMode: boolean) {
  mocks.exactSupport.mockImplementation(
    async (_target, capability) =>
      hostTakesCodeMode && capability === AGENT_SESSION_CREATE_CLAUDE_CODE_MODE_RUNTIME_CAPABILITY
  )
  mocks.call.mockImplementation(async (_target, method) =>
    method === 'agentSession.create' ? created() : { ok: true, value: {} }
  )
  startStructuredAgentLaunch('workspace-1', 'claude', {
    requestId: createNonSecureContextUuid(),
    executionHostId: 'local',
    launchOptions: { codeMode: 'true', effort: 'high' }
  })
  await vi.waitFor(() =>
    expect(mocks.call.mock.calls.some(([, method]) => method === 'agentSession.create')).toBe(true)
  )
  return createParams().options
}

describe('Code Mode at chat create', () => {
  it('goes to a host that takes it', async () => {
    expect(await launchClaudeInCodeMode(true)).toMatchObject({ codeMode: 'true' })
  })

  it('is left out for an older host, which would refuse the create, keeping the other picks', async () => {
    const options = await launchClaudeInCodeMode(false)
    expect(options?.codeMode).toBeUndefined()
    expect(options).toMatchObject({ effort: 'high' })
  })
})
