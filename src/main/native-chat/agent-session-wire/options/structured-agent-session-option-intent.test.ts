import { describe, expect, it } from 'vitest'
import { structuredAgentSessionOptionOverridesRefusal } from './structured-agent-session-option-intent'
import { CLAUDE_STRUCTURED_AGENT } from '../../../claude/structured/claude-structured-agent-definition'
import type { StructuredAgentRegistry } from '../providers/structured-agent-registry'

const agents: Pick<StructuredAgentRegistry, 'definition'> = {
  definition: (provider) => (provider === 'claude' ? CLAUDE_STRUCTURED_AGENT : null)
}

describe('launch-only Code Mode', () => {
  it('is accepted only when the chat is created', () => {
    const options = { model: 'opus', codeMode: 'true' }
    expect(
      structuredAgentSessionOptionOverridesRefusal(agents, 'claude', options, { atLaunch: true })
    ).toBeNull()
    // A later pick would change how the next spawn runs a transcript that needs Code Mode.
    expect(structuredAgentSessionOptionOverridesRefusal(agents, 'claude', options)).not.toBeNull()
  })

  it('refuses a non-boolean value at create', () => {
    expect(
      structuredAgentSessionOptionOverridesRefusal(
        agents,
        'claude',
        { codeMode: 'yes' },
        { atLaunch: true }
      )
    ).not.toBeNull()
  })
})
