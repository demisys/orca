import type { SessionOptionDescriptor } from '../../../native-chat/input/native-chat-session-options'
import { CLAUDE_CODE_MODE_OPTION } from '../catalog-providers/claude-code-mode-option'
import type { StructuredAgentSessionOptionState } from '../structured-agent-session-options'

/** A Code Mode chat's chip, shown on and never settable: Claude Code reads it only at launch. A chat
 *  without it shows nothing, so the menu offers no switch a running chat cannot take. */
export function structuredAgentSessionCodeModeDescriptor(
  state: Pick<StructuredAgentSessionOptionState, 'codeMode'>
): SessionOptionDescriptor | null {
  return state.codeMode
    ? {
        id: CLAUDE_CODE_MODE_OPTION.id,
        label: CLAUDE_CODE_MODE_OPTION.label,
        category: CLAUDE_CODE_MODE_OPTION.category,
        kind: { type: 'boolean', currentValue: true },
        valueSource: 'applied',
        transport: 'agent-session',
        settable: false,
        disabledReason: 'set-when-session-starts'
      }
    : null
}
