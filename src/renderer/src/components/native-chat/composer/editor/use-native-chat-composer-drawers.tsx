import type { ReactNode, RefObject } from 'react'
import { NativeChatComposePanel } from '../compose-panel/NativeChatComposePanel'
import { useNativeChatComposeControls } from '../compose-panel/use-native-chat-compose-controls'
import { NativeChatTerminalPanel } from '../terminal-panel/NativeChatTerminalPanel'
import { useNativeChatTerminalDockControls } from '../terminal-panel/use-native-chat-terminal-dock-controls'
import type { NativeChatComposerInput } from './native-chat-composer-input'

export type NativeChatComposerDrawers = {
  /** The docked shell and the compose panel, drawn above the composer card. */
  panels: ReactNode
  /** Props for the composer's action row: the compose and terminal toggles. */
  actions: {
    onCompose: (() => void) | undefined
    terminalOpen: boolean
    onToggleTerminal: (() => void) | undefined
  }
}

/** The drawers that open above the composer: the chat's docked shell and the compose panel. */
export function useNativeChatComposerDrawers(input: {
  draftScopeKey: string
  inputRef: RefObject<NativeChatComposerInput | null>
  /** The chat whose docked shell to show; undefined when this composer has no dock. */
  dockTabId: string | undefined
  /** Disables the compose panel's Insert. */
  disabled: boolean
  canCompose: boolean
}): NativeChatComposerDrawers {
  const { draftScopeKey, inputRef } = input
  const compose = useNativeChatComposeControls(draftScopeKey, inputRef)
  const terminal = useNativeChatTerminalDockControls(input.dockTabId, inputRef)
  const { terminalDock, terminalOpen } = terminal
  const panels = (
    <>
      {terminalDock && terminalOpen ? (
        <NativeChatTerminalPanel
          key={terminalDock.ownerTabId}
          dock={terminalDock}
          onClose={terminal.closeTerminal}
        />
      ) : null}
      <NativeChatComposePanel
        key={draftScopeKey}
        target={compose.composeTarget}
        scopeKey={draftScopeKey}
        insertDisabled={input.disabled}
        onClose={compose.closeCompose}
        inputRef={inputRef}
      />
    </>
  )
  return {
    panels,
    actions: {
      onCompose: input.canCompose ? compose.toggleCompose : undefined,
      terminalOpen,
      onToggleTerminal: terminalDock ? terminal.toggleTerminal : undefined
    }
  }
}
