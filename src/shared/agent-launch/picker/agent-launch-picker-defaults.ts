import { isAgentPermissionChoice } from '../permissions/tui-agent-permission-choice'
import { projectAgentLaunchProfile } from '../choices/agent-launch-profile'
import { structuredLaunchSeedOptions } from '../../native-chat/input/session-options/native-chat-session-option-defaults'
import { isAgentChatPermissionChoice } from '../permissions/agent-chat-permission-mode'
import type { GlobalSettings } from '../../settings/global-settings-types'
import type { TuiAgent } from '../catalog/tui-agent'
import type { AgentPickerEntry } from './agent-launch-picker'
import { CLAUDE_CODE_MODE_OPTION_ID } from '../../agent-session/options/catalog-providers/claude-code-mode-option'

export type AgentPickerDefaultSettings = Partial<
  Pick<
    GlobalSettings,
    | 'agentLaunchChoices'
    | 'agentDefaultArgs'
    | 'agentPermissionDefault'
    | 'agentPermissionOverrides'
    | 'nativeChatSessionOptions'
    | 'nativeChatPermissionMode'
    | 'nativeChatClaudeCodeMode'
  >
>

/** The settings the picker's seeds read, for its cache key. */
export function agentPickerSeedSettings(settings: AgentPickerDefaultSettings | null | undefined) {
  return (
    settings && {
      agentDefaultArgs: settings.agentDefaultArgs,
      agentLaunchChoices: settings.agentLaunchChoices,
      agentPermissionDefault: settings.agentPermissionDefault,
      agentPermissionOverrides: settings.agentPermissionOverrides,
      nativeChatSessionOptions: settings.nativeChatSessionOptions,
      nativeChatPermissionMode: settings.nativeChatPermissionMode,
      nativeChatClaudeCodeMode: settings.nativeChatClaudeCodeMode
    }
  )
}

export function agentPickerChoiceSeeds(
  agent: TuiAgent,
  settings: AgentPickerDefaultSettings | null | undefined,
  /** This client's remembered Code Mode: a chat-only launch choice no host saves. */
  codeMode = false
): Pick<AgentPickerEntry, 'terminal' | 'structured' | 'arguments'> {
  const profile = projectAgentLaunchProfile(agent, settings, { target: 'structured' })
  const { model, permissionMode, ...options } = structuredLaunchSeedOptions(settings, agent) ?? {}
  return {
    terminal: profile.choices,
    structured: {
      ...(model ? { model } : {}),
      options: {
        ...options,
        ...(agent === 'claude' && codeMode ? { [CLAUDE_CODE_MODE_OPTION_ID]: 'true' } : {})
      },
      ...(isAgentChatPermissionChoice(permissionMode) ? { permissionMode } : {})
    },
    arguments: profile.args
  }
}

/** A saved setup (a bot's or an automation's) keeps only its own picks, never this client's
 *  remembered Code Mode. */
export function withoutRememberedCodeMode(
  structured: AgentPickerEntry['structured']
): AgentPickerEntry['structured'] {
  const { [CLAUDE_CODE_MODE_OPTION_ID]: _remembered, ...options } = structured.options ?? {}
  return { ...structured, options }
}

/** Lays this client's remembered Code Mode over a host's chat seeds, which never carry it. */
export function withRememberedCodeMode(
  host: AgentPickerEntry['structured'] | undefined,
  agent: TuiAgent,
  codeMode = false
): AgentPickerEntry['structured'] | undefined {
  return host && agent === 'claude' && codeMode
    ? { ...host, options: { ...host.options, [CLAUDE_CODE_MODE_OPTION_ID]: 'true' } }
    : host
}

export function usableAgentPickerDefaultSettings(
  value: unknown
): value is AgentPickerDefaultSettings {
  const record = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
  const argsRecord = (value: unknown) =>
    value === undefined ||
    (record(value) && Object.values(value).every((v) => typeof v === 'string'))
  const permissionsRecord = (value: unknown) =>
    value === undefined || (record(value) && Object.values(value).every(isAgentPermissionChoice))
  return (
    record(value) &&
    argsRecord(value.agentDefaultArgs) &&
    permissionsRecord(value.agentPermissionOverrides) &&
    (value.agentPermissionDefault === undefined ||
      isAgentPermissionChoice(value.agentPermissionDefault)) &&
    (value.agentPermission === undefined ||
      (record(value.agentPermission) &&
        isAgentPermissionChoice(value.agentPermission.default) &&
        argsRecord(value.agentPermission.userArgs) &&
        permissionsRecord(value.agentPermission.overrides)))
  )
}
