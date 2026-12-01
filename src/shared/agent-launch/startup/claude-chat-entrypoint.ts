import { overlayEnvironmentVariables } from '../../shell/launch/environment-overlay'

export const CLAUDE_ENTRYPOINT_ENV = 'CLAUDE_CODE_ENTRYPOINT'
const ORCA_CLAUDE_CHAT_ENTRYPOINT = 'orca'
// Claude Code allows headless Code Mode only for its Agent SDK entrypoints (checked on 2.1.333).
const CLAUDE_CODE_MODE_CHAT_ENTRYPOINT = 'sdk-ts'

/** Only structured chats own this identity; other Claude processes retain their CLI default. */
export function withOrcaClaudeChatEntrypoint(
  env: Readonly<Record<string, string>>,
  platform: NodeJS.Platform,
  /** A chat launched in Code Mode runs as an Agent SDK app instead of as Orca. */
  { codeMode = false }: { codeMode?: boolean } = {}
): Record<string, string> {
  return overlayEnvironmentVariables(
    env,
    {
      [CLAUDE_ENTRYPOINT_ENV]: codeMode
        ? CLAUDE_CODE_MODE_CHAT_ENTRYPOINT
        : ORCA_CLAUDE_CHAT_ENTRYPOINT
    },
    platform
  )
}
