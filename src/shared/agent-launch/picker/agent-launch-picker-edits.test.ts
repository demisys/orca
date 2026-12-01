import { describe, expect, it } from 'vitest'
import { applyAgentPickerEdit, type AgentPickerEdit } from './agent-launch-picker-edits'
import type { AgentPickerDraft, AgentPickerEntry } from './agent-launch-picker'

const claude = {
  agent: 'claude',
  label: 'Claude',
  rows: [],
  surfaces: ['chat', 'terminal'],
  defaultSurface: 'chat',
  terminal: { options: {} },
  structured: { options: {} },
  catalog: { origin: 'unknown' },
  catalogRead: 'settled'
} as unknown as AgentPickerEntry

function applyAll(edits: AgentPickerEdit[]): AgentPickerDraft {
  return edits.reduce((draft, edit) => applyAgentPickerEdit(claude, draft, edit), {
    agent: 'claude',
    surface: 'chat',
    choices: {}
  } as unknown as AgentPickerDraft)
}

describe('applyAgentPickerEdit with Code Mode', () => {
  const codeOn: AgentPickerEdit[] = [
    { kind: 'choice', patch: { model: 'opus' } },
    { kind: 'choice', patch: { options: { effort: 'max' } } },
    { kind: 'choice', patch: { options: { codeMode: 'true' } } }
  ]

  it('keeps Code Mode when the user picks another model', () => {
    const draft = applyAll([...codeOn, { kind: 'choice', patch: { model: 'sonnet' } }])
    // The old model's options still reset; only the launch choice carries over.
    expect(draft.choices).toEqual({ model: 'sonnet', options: { codeMode: 'true' } })
    expect(draft.delegated).not.toContain('codeMode')
  })

  it('keeps Code Mode when the model goes back to the agent default', () => {
    const draft = applyAll([...codeOn, { kind: 'remove-chip', key: 'model' }])
    expect(draft.choices.options?.codeMode).toBe('true')
    expect(draft.delegated).not.toContain('codeMode')
  })

  it('still lets the user turn Code Mode off after a model change', () => {
    const draft = applyAll([
      ...codeOn,
      { kind: 'choice', patch: { model: 'sonnet' } },
      { kind: 'choice', patch: { options: { codeMode: 'false' } } }
    ])
    expect(draft.choices.options).toEqual({ codeMode: 'false' })
  })
})
