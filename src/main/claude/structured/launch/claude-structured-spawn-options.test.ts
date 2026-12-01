import { describe, expect, it } from 'vitest'
import { claudeStructuredSpawnOptions } from './claude-structured-spawn-options'
import type { ClaudeStructuredSdkOptions } from './claude-structured-launch-resolution'

function spawn(options: ClaudeStructuredSdkOptions, saved: Record<string, string>) {
  return claudeStructuredSpawnOptions({
    launch: { options, resumesTranscript: true },
    saved,
    effortFlag: 'supported',
    flagSettingsControl: 'supported'
  })
}

describe('Code Mode launch settings', () => {
  it('adds the flag beside the saved Fast choice in the SDK settings', () => {
    const result = spawn({ extraArgs: {} }, { codeMode: 'true', fastMode: 'false' })
    expect(result.codeMode).toBe(true)
    expect(result.sdkOptions.settings).toEqual({
      fastMode: false,
      env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' }
    })
  })

  it("joins the user's own --settings JSON, which replaces the SDK's", () => {
    const result = spawn(
      { extraArgs: { settings: '{"fastMode":true,"env":{"FOO":"bar"}}' } },
      { codeMode: 'true' }
    )
    expect(result.codeMode).toBe(true)
    expect(result.sdkOptions.settings).toBeUndefined()
    expect(JSON.parse(String(result.sdkOptions.extraArgs?.settings))).toEqual({
      fastMode: true,
      env: { FOO: 'bar', CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' }
    })
  })

  it('stays off when the settings are a file it cannot add to', () => {
    const result = spawn({ extraArgs: { settings: '/tmp/settings.json' } }, { codeMode: 'true' })
    expect(result.codeMode).toBeUndefined()
    expect(result.sdkOptions.extraArgs?.settings).toBe('/tmp/settings.json')
  })

  it('leaves a chat saved without Code Mode untouched', () => {
    const result = spawn({ extraArgs: {} }, { codeMode: 'false' })
    expect(result.codeMode).toBeUndefined()
    expect(result.sdkOptions.settings).toBeUndefined()
  })
})
