import { useAppStore } from '@/store/index'
import { CLAUDE_CODE_MODE_OPTION_ID } from '../../../../shared/agent-session/options/catalog-providers/claude-code-mode-option'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../shared/agent-launch/picker/agent-launch-picker'

function remember(entry: AgentPickerEntry, draft: AgentPickerDraft): void {
  // Only a Claude chat the user starts offers the chip; a bot's kept setup and text actions don't.
  if (
    entry.agent !== 'claude' ||
    draft.surface !== 'chat' ||
    entry.textGeneration ||
    entry.keptSetup
  ) {
    return
  }
  // Only a chip the user set counts: an untouched one shows defaults that may be a host's.
  const picked = draft.choices.options?.[CLAUDE_CODE_MODE_OPTION_ID]
  if (picked !== 'true' && picked !== 'false') {
    return
  }
  const on = picked === 'true'
  const { settings, updateSettings } = useAppStore.getState()
  if ((settings?.nativeChatClaudeCodeMode === true) !== on) {
    void updateSettings({ nativeChatClaudeCodeMode: on })
  }
}

/** Remembers the Code Mode a Claude chat launch used, once the launch is accepted, so new Claude
 *  chats start the same way until a launch turns it off. Returns the launch's result. */
export function rememberLaunchedCodeMode<T>(
  entry: AgentPickerEntry,
  draft: AgentPickerDraft,
  launched: T
): T {
  void Promise.resolve(launched).then(
    (accepted) => {
      if (accepted !== false) {
        remember(entry, draft)
      }
    },
    // The launch's own caller handles its failure.
    () => {}
  )
  return launched
}
