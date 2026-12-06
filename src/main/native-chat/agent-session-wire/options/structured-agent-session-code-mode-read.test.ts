import { describe, expect, it } from 'vitest'
import { CLAUDE_STRUCTURED_AGENT } from '../../../claude/structured/claude-structured-agent-definition'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../../antigravity/antigravity-acp-launch-spec'
import { acpStructuredAgentDefinition } from '../../../acp/session/acp-structured-agent-definitions'
import { getAgentSessionOptionCatalog } from '../../../../shared/agent-session/options/agent-session-option-catalog'
import {
  applyStructuredAgentSessionOptions,
  createStructuredAgentSessionOptionState
} from '../../../../shared/agent-session/options/structured-agent-session-options'
import {
  canSetStructuredAgentSessionOption,
  lockedStructuredAgentSessionOptionSnapshot,
  structuredAgentSessionOptionSnapshot
} from '../../../../shared/agent-session/options/view/structured-agent-session-option-snapshot'
import { nativeChatOptionValuesLabel } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { optionRefreshHost } from '../host/testing/structured-agent-session-option-refresh.test-fixture'

async function claudeChat(options: Record<string, string>) {
  const result = await optionRefreshHost({
    provider: 'claude',
    options,
    definition: CLAUDE_STRUCTURED_AGENT
  }).read()
  const seed = getAgentSessionOptionCatalog('claude')!
  const state = applyStructuredAgentSessionOptions(
    createStructuredAgentSessionOptionState('claude', seed),
    seed,
    result
  )
  return { result, state, snapshot: structuredAgentSessionOptionSnapshot(state) }
}

describe("a running chat's Code Mode", () => {
  it('shows on, not settable, with why, for a chat launched in it', async () => {
    const { result, state, snapshot } = await claudeChat({ model: 'opus', codeMode: 'true' })
    expect(result.codeMode).toBe(true)
    const codeMode = snapshot.find((descriptor) => descriptor.id === 'codeMode')
    expect(codeMode).toMatchObject({
      kind: { type: 'boolean', currentValue: true },
      settable: false,
      disabledReason: 'set-when-session-starts'
    })
    expect(canSetStructuredAgentSessionOption(state, 'codeMode', false, snapshot)).toBe(false)
    // A starting chat locks picks, but the chip keeps its own reason.
    expect(
      lockedStructuredAgentSessionOptionSnapshot(snapshot).find((d) => d.id === 'codeMode')
    ).toEqual(codeMode)
    expect(nativeChatOptionValuesLabel([codeMode!], (key) => key)).toBe('code')
  })

  it('shows nothing for a chat without it, launched off, or another agent', async () => {
    const unset: Record<string, string>[] = [
      { model: 'opus' },
      { model: 'opus', codeMode: 'false' }
    ]
    for (const options of unset) {
      const { result, snapshot } = await claudeChat(options)
      expect(result.codeMode).toBeUndefined()
      expect(snapshot.some((descriptor) => descriptor.id === 'codeMode')).toBe(false)
    }
    const agy = await optionRefreshHost({
      provider: 'antigravity',
      options: { codeMode: 'true' },
      definition: acpStructuredAgentDefinition(ANTIGRAVITY_LAUNCH_SPEC)
    }).read()
    expect(agy.codeMode).toBeUndefined()
  })

  it('clears when a later answer no longer reports it', async () => {
    const { state } = await claudeChat({ model: 'opus', codeMode: 'true' })
    const { result } = await claudeChat({ model: 'opus' })
    const seed = getAgentSessionOptionCatalog('claude')!
    const next = applyStructuredAgentSessionOptions(state, seed, result)
    expect(structuredAgentSessionOptionSnapshot(next).some((d) => d.id === 'codeMode')).toBe(false)
  })
})
