import { decodeStructuredAgentSessionOptionValue } from '../../../../shared/agent-session/options/selection/structured-agent-session-option-codec'
import type {
  ClaudeStructuredLaunch,
  ClaudeStructuredSdkOptions
} from './claude-structured-launch-resolution'
import type { ClaudeSession } from '../claude-structured-session-state'
import { claudePromptSuggestionPause } from '../claude-prompt-suggestion-pause'
import {
  claudeEffortLevel,
  restoredClaudeStructuredSessionOptions
} from './claude-structured-options'
import type { ClaudeCliFlagFact } from '../../cli-capabilities/claude-cli-flag-support'
import {
  CLAUDE_CODE_MODE_ENV,
  CLAUDE_CODE_MODE_OPTION_ID
} from '../../../../shared/agent-session/options/catalog-providers/claude-code-mode-option'

/** Saved choices replace configured flags so the CLI receives each flag once. */
function withoutConfiguredFlag(
  options: ClaudeStructuredSdkOptions,
  flag: string
): ClaudeStructuredSdkOptions {
  if (!options.extraArgs || !Object.hasOwn(options.extraArgs, flag)) {
    return options
  }
  const { [flag]: _configured, ...extraArgs } = options.extraArgs
  return { ...options, extraArgs }
}

export type ClaudeStructuredSpawnOptions = {
  sdkOptions: ClaudeStructuredSdkOptions
  options: Map<string, string>
  /** Saved Fast must be applied before input when launch settings cannot carry it. */
  fastModeAtStart: boolean
  /** The chat was saved in Plan; a kept agent may still be in it. */
  savedPlan: boolean
  /** The setting and CLI allow suggestions; a kept agent may run with them whatever this launch asks. */
  suggestionsAllowed?: boolean
  /** Launched in Code Mode with the flag in its settings; runs as an Agent SDK app. */
  codeMode?: true
} & Partial<Pick<ClaudeSession, 'cliFlag' | 'flagSettingsControl'>>

/** Pass SDK-valid saved choices through; let the installed CLI reject unsupported values. */
export function claudeStructuredSpawnOptions(input: {
  launch: Pick<ClaudeStructuredLaunch, 'options' | 'resumesTranscript'>
  saved: Readonly<Record<string, string>> | undefined
  effortFlag: ClaudeCliFlagFact
  flagSettingsControl: ClaudeCliFlagFact
}): ClaudeStructuredSpawnOptions {
  const saved = restoredClaudeStructuredSessionOptions(input.saved)
  const options = new Map<string, string>()
  let sdkOptions: ClaudeStructuredSdkOptions = { ...input.launch.options }
  let fastModeAtStart = false
  const model = saved.get('model')
  if (model !== undefined) {
    options.set('model', model)
    sdkOptions = { ...withoutConfiguredFlag(sdkOptions, 'model'), model }
  }
  const effort = saved.get('effort')
  // Without a proven flag, the first message's control applies saved effort where the CLI has one.
  const numericEffort = effort === undefined ? undefined : claudeEffortLevel(effort)
  if (effort !== undefined && numericEffort !== undefined && input.effortFlag === 'supported') {
    options.set('effort', effort)
    sdkOptions = { ...withoutConfiguredFlag(sdkOptions, 'effort'), effort: numericEffort }
  }
  const fastMode = saved.get('fastMode')
  if (fastMode !== undefined) {
    const decoded = decodeStructuredAgentSessionOptionValue('fastMode', fastMode)
    if (typeof decoded === 'boolean') {
      // New sessions may require Fast opt-in before input; explicit --settings must remain intact.
      if (
        (!decoded || input.launch.resumesTranscript) &&
        !Object.hasOwn(sdkOptions.extraArgs ?? {}, 'settings')
      ) {
        options.set('fastMode', fastMode)
        // Laid over the launch's own overlay: a tidy-up's turns every configured hook off there.
        const overlay = typeof sdkOptions.settings === 'object' ? sdkOptions.settings : {}
        sdkOptions.settings = { ...overlay, fastMode: decoded }
      } else if (input.flagSettingsControl !== 'unsupported') {
        options.set('fastMode', fastMode)
        fastModeAtStart = true
      }
    }
  }
  const codeMode =
    input.saved?.[CLAUDE_CODE_MODE_OPTION_ID] === 'true'
      ? withClaudeCodeModeSettings(sdkOptions)
      : null
  if (codeMode) {
    sdkOptions = codeMode
  }
  return {
    sdkOptions,
    options,
    fastModeAtStart,
    savedPlan: input.saved?.interactionMode === 'plan',
    suggestionsAllowed: sdkOptions.promptSuggestions === true,
    ...(codeMode ? { codeMode: true as const } : {})
  }
}

/** Claude Code reads the flag only from `--settings`; null when that is a file Orca cannot add to. */
function withClaudeCodeModeSettings(
  options: ClaudeStructuredSdkOptions
): ClaudeStructuredSdkOptions | null {
  const withFlag = (settings: Record<string, unknown>) => {
    const env = isSettingsObject(settings.env) ? settings.env : {}
    return { ...settings, env: { ...env, [CLAUDE_CODE_MODE_ENV]: '1' } }
  }
  // The user's own `--settings` replaces the SDK's, so the flag joins that JSON instead.
  if (options.extraArgs && Object.hasOwn(options.extraArgs, 'settings')) {
    const configured = parseSettingsObject(options.extraArgs.settings)
    return configured
      ? {
          ...options,
          extraArgs: { ...options.extraArgs, settings: JSON.stringify(withFlag(configured)) }
        }
      : null
  }
  if (typeof options.settings === 'string') {
    const parsed = parseSettingsObject(options.settings)
    return parsed ? { ...options, settings: withFlag(parsed) } : null
  }
  return { ...options, settings: withFlag({ ...options.settings }) }
}

function parseSettingsObject(value: string | null | undefined): Record<string, unknown> | null {
  if (!value?.trim().startsWith('{')) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(value)
    return isSettingsObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

function isSettingsObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Orca passes this flag only for a Full access chat; the agent's own arguments cannot carry it. */
export function claudeLaunchSkipsPermissions(
  options: Pick<ClaudeStructuredSdkOptions, 'extraArgs'>
): boolean {
  return Object.hasOwn(options.extraArgs ?? {}, 'dangerously-skip-permissions')
}

export function adoptClaudeStructuredSpawnOptions(
  session: Pick<
    ClaudeSession,
    | 'translator'
    | 'launchIntent'
    | 'fastModeAtStart'
    | 'savedPlan'
    | 'appliedInputOptions'
    | 'cliFlag'
    | 'flagSettingsControl'
    | 'promptSuggestionPause'
  >,
  spawn: ClaudeStructuredSpawnOptions
): void {
  const { extraArgs, permissionMode } = spawn.sdkOptions
  // A configured `--model` in the agent's arguments survives when the chat saved none.
  const configuredModel = typeof extraArgs?.model === 'string' ? extraArgs.model : undefined
  session.launchIntent = {
    model: spawn.sdkOptions.model ?? configuredModel,
    permissionMode: claudeLaunchSkipsPermissions(spawn.sdkOptions)
      ? 'bypassPermissions'
      : permissionMode
  }
  session.fastModeAtStart = spawn.fastModeAtStart
  session.savedPlan = spawn.savedPlan
  session.cliFlag = spawn.cliFlag
  session.flagSettingsControl = spawn.flagSettingsControl
  session.promptSuggestionPause = spawn.suggestionsAllowed
    ? claudePromptSuggestionPause()
    : undefined
  const fastMode = spawn.options.get('fastMode')
  if (fastMode !== undefined && !spawn.fastModeAtStart) {
    session.appliedInputOptions.set('fastMode', fastMode)
  }
  const model = spawn.options.get('model')
  if (model !== undefined) {
    session.translator?.modelWritten(model)
  }
}
