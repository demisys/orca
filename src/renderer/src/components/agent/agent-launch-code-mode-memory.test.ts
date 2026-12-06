import { beforeEach, describe, expect, it, vi } from 'vitest'
import { agentPickerChoiceSeeds } from '../../../../shared/agent-launch/picker/agent-launch-picker-defaults'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../shared/agent-launch/picker/agent-launch-picker'

const store = vi.hoisted(() => {
  const settings: { nativeChatClaudeCodeMode?: boolean } = {}
  return {
    settings,
    updateSettings: vi.fn(async (updates: { nativeChatClaudeCodeMode?: boolean }) => {
      Object.assign(settings, updates)
    })
  }
})
vi.mock('@/store/index', () => ({ useAppStore: { getState: () => store } }))

const { rememberLaunchedCodeMode } = await import('./agent-launch-code-mode-memory')
const { agentLaunchSetupState } = await import('./agent-launch-setup-state')

function claude(codeMode: boolean, extra: Partial<AgentPickerEntry> = {}): AgentPickerEntry {
  return {
    agent: 'claude',
    label: 'Claude',
    rows: [],
    surfaces: ['chat', 'terminal'],
    defaultSurface: 'chat',
    ...agentPickerChoiceSeeds('claude', {}, codeMode),
    catalog: { origin: 'unknown' },
    catalogRead: 'settled',
    ...extra
  }
}

function draft(
  options?: Record<string, string>,
  surface: 'chat' | 'terminal' = 'chat'
): AgentPickerDraft {
  return { agent: 'claude', surface, choices: options ? { options } : {} }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  store.settings.nativeChatClaudeCodeMode = undefined
  store.updateSettings.mockClear()
})

describe('remembered Code Mode in the launch panel', () => {
  it('shows the chip on for a new Claude chat when remembered', () => {
    const row = (codeMode: boolean) =>
      agentLaunchSetupState(claude(codeMode), draft()).optionRows.find((r) => r.id === 'codeMode')
    expect(row(true)?.kind).toMatchObject({ type: 'boolean', currentValue: true })
    expect(row(false)?.kind).toMatchObject({ type: 'boolean', currentValue: false })
  })

  it("offers no chip in a bot's kept setup, which could never carry it", () => {
    const state = agentLaunchSetupState(claude(true, { keptSetup: {} }), draft())
    expect(state.optionRows.some((r) => r.id === 'codeMode')).toBe(false)
  })

  it('remembers an accepted launch, on and then off', async () => {
    rememberLaunchedCodeMode(claude(false), draft({ codeMode: 'true' }), true)
    await flush()
    expect(store.settings.nativeChatClaudeCodeMode).toBe(true)
    rememberLaunchedCodeMode(claude(true), draft({ codeMode: 'false' }), Promise.resolve(true))
    await flush()
    expect(store.settings.nativeChatClaudeCodeMode).toBe(false)
  })

  it('keeps a remembered choice through an untouched launch without writing', async () => {
    store.settings.nativeChatClaudeCodeMode = true
    rememberLaunchedCodeMode(claude(true), draft(), undefined)
    // A host's seeds, which lack the remembered value, leave it as it was too.
    rememberLaunchedCodeMode(claude(false), draft(), true)
    await flush()
    expect(store.updateSettings).not.toHaveBeenCalled()
    expect(store.settings.nativeChatClaudeCodeMode).toBe(true)
  })

  it('ignores refused launches, terminals, bots and text actions', async () => {
    const on = draft({ codeMode: 'true' })
    rememberLaunchedCodeMode(claude(false), on, false)
    rememberLaunchedCodeMode(claude(false), on, Promise.resolve(false))
    rememberLaunchedCodeMode(claude(false), on, Promise.reject(new Error('no')))
    rememberLaunchedCodeMode(claude(false), draft({ codeMode: 'true' }, 'terminal'), true)
    rememberLaunchedCodeMode(claude(false, { keptSetup: {} }), on, true)
    await flush()
    expect(store.updateSettings).not.toHaveBeenCalled()
  })
})
