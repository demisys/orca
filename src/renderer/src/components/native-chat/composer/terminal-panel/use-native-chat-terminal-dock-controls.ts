import type { RefObject } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { isInChatDockPanelOf } from './chat-dock-terminal-portal'
import { useNativeChatTerminalDock, type NativeChatTerminalDock } from './NativeChatTerminalPanel'
import {
  setNativeChatTerminalPanelOpen,
  useNativeChatTerminalPanelOpen
} from './native-chat-terminal-panel-state'

export type NativeChatTerminalDockControls = {
  terminalDock: NativeChatTerminalDock | null
  terminalOpen: boolean
  toggleTerminal: () => void
  closeTerminal: () => void
}

/** A chat's docked shell plus the composer's show/hide handlers, which hand focus back to the composer. */
export function useNativeChatTerminalDockControls(
  chatTabId: string | undefined,
  composerRef: RefObject<{ focus: () => void } | null>
): NativeChatTerminalDockControls {
  const terminalDock = useNativeChatTerminalDock(chatTabId)
  const terminalOpen = useNativeChatTerminalPanelOpen(terminalDock?.ownerTabId)
  const toggleTerminal = useLatestHandler(() => {
    if (terminalDock) {
      setNativeChatTerminalPanelOpen(terminalDock.ownerTabId, !terminalOpen)
      if (terminalOpen) {
        composerRef.current?.focus()
      }
    }
  })
  const closeTerminal = useLatestHandler(() => {
    if (!terminalDock) {
      return
    }
    // The shell is about to move out of view; keep typing landing in this chat, not on <body>.
    const active = document.activeElement
    const focusComposer =
      !active || active === document.body || isInChatDockPanelOf(active, terminalDock.ownerTabId)
    setNativeChatTerminalPanelOpen(terminalDock.ownerTabId, false)
    if (focusComposer) {
      composerRef.current?.focus()
    }
  })
  return { terminalDock, terminalOpen, toggleTerminal, closeTerminal }
}
