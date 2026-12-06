import { describe, expect, it } from 'vitest'
import {
  agentPickerChoiceSeeds,
  withoutRememberedCodeMode,
  withRememberedCodeMode
} from './agent-launch-picker-defaults'

describe('a remembered Code Mode in picker seeds', () => {
  it('seeds only Claude chat defaults', () => {
    const claude = agentPickerChoiceSeeds('claude', {}, true)
    expect(claude.structured.options).toEqual({ codeMode: 'true' })
    expect(claude.terminal.options ?? {}).not.toHaveProperty('codeMode')
    expect(agentPickerChoiceSeeds('claude', {}, false).structured.options).toEqual({})
    expect(agentPickerChoiceSeeds('codex', {}, true).structured.options).toEqual({})
  })

  it("is laid over a host's chat seeds, which never carry it", () => {
    const host = { model: 'opus', options: { effort: 'high' } }
    expect(withRememberedCodeMode(host, 'claude', true)).toEqual({
      model: 'opus',
      options: { effort: 'high', codeMode: 'true' }
    })
    expect(withRememberedCodeMode(host, 'claude', false)).toBe(host)
    expect(withRememberedCodeMode(host, 'codex', true)).toBe(host)
    // No host answer keeps the entry's own seeds, which already hold it.
    expect(withRememberedCodeMode(undefined, 'claude', true)).toBeUndefined()
  })

  it("is dropped from a saved setup's seeds, keeping the rest", () => {
    expect(
      withoutRememberedCodeMode({ model: 'opus', options: { effort: 'high', codeMode: 'true' } })
    ).toEqual({ model: 'opus', options: { effort: 'high' } })
  })
})
