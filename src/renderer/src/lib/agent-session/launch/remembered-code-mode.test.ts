import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => {
  const settings: { nativeChatClaudeCodeMode?: boolean } = {}
  return { settings }
})
vi.mock('@/store/index', () => ({ useAppStore: { getState: () => store } }))

const { withRememberedCodeMode } = await import('./remembered-code-mode')

beforeEach(() => {
  store.settings.nativeChatClaudeCodeMode = true
})

describe('a remembered Code Mode at chat launch', () => {
  it('starts a draft-less Claude chat in it, keeping its other options', () => {
    expect(withRememberedCodeMode({ agent: 'claude' }, undefined)).toEqual({ codeMode: 'true' })
    expect(withRememberedCodeMode({ agent: 'claude' }, { effort: 'high' })).toEqual({
      effort: 'high',
      codeMode: 'true'
    })
  })

  it('keeps a picked value, and leaves other agents, resumes and forks alone', () => {
    const off = { codeMode: 'false' }
    expect(withRememberedCodeMode({ agent: 'claude' }, off)).toBe(off)
    expect(withRememberedCodeMode({ agent: 'codex' }, undefined)).toBeUndefined()
    expect(withRememberedCodeMode({ agent: 'claude', resumeFrom: {} }, undefined)).toBeUndefined()
    expect(withRememberedCodeMode({ agent: 'claude', forkFrom: {} }, undefined)).toBeUndefined()
  })

  it('adds nothing while nothing is remembered', () => {
    store.settings.nativeChatClaudeCodeMode = false
    expect(withRememberedCodeMode({ agent: 'claude' }, undefined)).toBeUndefined()
  })
})
