import type { CatalogOption } from './agent-session-option-catalog-types'

/** A Claude chat's launch-only choice to run Claude Code's experimental Code Mode. */
export const CLAUDE_CODE_MODE_OPTION_ID = 'codeMode'

/** Claude Code reads it only from the env block of `--settings` in a headless launch. */
export const CLAUDE_CODE_MODE_ENV = 'CLAUDE_CODE_EXPERIMENTAL_CODE_MODE'

/** Chat launches only: no CLI form, and a running chat cannot switch it. */
export const CLAUDE_CODE_MODE_OPTION: CatalogOption = {
  id: CLAUDE_CODE_MODE_OPTION_ID,
  label: 'Code Mode',
  category: 'mode',
  kind: { type: 'boolean', defaultValue: false },
  apply: { midSession: { kind: 'unsupported' } }
}

export type ClaudeCodeModeSettings = {
  /** Whether new Claude chats start in Code Mode: the choice the last chat launched from the setup
   *  panel made. Absent = off. */
  nativeChatClaudeCodeMode?: boolean
}
