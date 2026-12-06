import { useAppStore } from '@/store/index'
import { CLAUDE_CODE_MODE_OPTION_ID } from '../../../../../shared/agent-session/options/catalog-providers/claude-code-mode-option'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'

/** A new Claude chat starts in Code Mode while the user's last setup-panel launch left it on.
 *  A launch that picked a value keeps it; a resume or fork keeps its source's own. */
export function withRememberedCodeMode(
  launch: { agent: TuiAgent; resumeFrom?: unknown; forkFrom?: unknown },
  options: Readonly<Record<string, string>> | undefined
): Readonly<Record<string, string>> | undefined {
  if (
    launch.agent !== 'claude' ||
    launch.resumeFrom ||
    launch.forkFrom ||
    options?.[CLAUDE_CODE_MODE_OPTION_ID] !== undefined ||
    useAppStore.getState().settings?.nativeChatClaudeCodeMode !== true
  ) {
    return options
  }
  return { ...options, [CLAUDE_CODE_MODE_OPTION_ID]: 'true' }
}
