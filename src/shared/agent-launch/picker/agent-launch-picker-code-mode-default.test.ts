import { describe, expect, it } from 'vitest'
import { agentPickerChoiceSeeds } from './agent-launch-picker-defaults'
import {
  agentPickerLaunchInputs,
  type AgentPickerDraft,
  type AgentPickerEntry
} from './agent-launch-picker'

function entry(agent: 'claude' | 'codex', codeMode: boolean): AgentPickerEntry {
  return {
    agent,
    label: agent,
    rows: [],
    surfaces: ['chat', 'terminal'],
    defaultSurface: 'chat',
    ...agentPickerChoiceSeeds(agent, {}, codeMode),
    catalog: { origin: 'unknown' },
    catalogRead: 'settled'
  }
}

function draft(surface: 'chat' | 'terminal', options?: Record<string, string>): AgentPickerDraft {
  return { agent: 'claude', surface, choices: options ? { options } : {} }
}

describe('a remembered Code Mode', () => {
  it('seeds only Claude chat defaults', () => {
    expect(entry('claude', true).structured.options).toEqual({ codeMode: 'true' })
    expect(entry('claude', true).terminal.options ?? {}).not.toHaveProperty('codeMode')
    expect(entry('claude', false).structured.options).toEqual({})
    expect(entry('codex', true).structured.options).toEqual({})
  })

  it('rides in a chat launch the user did not change', () => {
    const inputs = agentPickerLaunchInputs(draft('chat'), entry('claude', true))
    expect(inputs.chatSessionOptions).toMatchObject({ codeMode: 'true' })
  })

  it('yields to the launch turning it off', () => {
    const inputs = agentPickerLaunchInputs(
      draft('chat', { codeMode: 'false' }),
      entry('claude', true)
    )
    expect(inputs.chatSessionOptions?.codeMode).toBe('false')
  })

  it('stays out of terminal launches and chats with nothing remembered', () => {
    const terminal = agentPickerLaunchInputs(draft('terminal'), entry('claude', true))
    expect(terminal.chatSessionOptions?.codeMode).toBeUndefined()
    expect(terminal.sessionOptions?.codeMode).toBeUndefined()
    expect(terminal.agentArgs ?? '').not.toContain('codeMode')
    const unset = agentPickerLaunchInputs(draft('chat'), entry('claude', false))
    expect(unset.chatSessionOptions?.codeMode).toBeUndefined()
  })
})
