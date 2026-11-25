import { useState, type RefObject } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { NativeChatComposerInput } from '../editor/native-chat-composer-input'
import { nativeChatComposeTarget, type NativeChatComposeTarget } from './NativeChatComposePanel'

export type NativeChatComposeControls = {
  /** Null while the panel is closed, or when it opened for another draft scope. */
  composeTarget: NativeChatComposeTarget | null
  toggleCompose: () => void
  closeCompose: () => void
}

/** The compose panel's open state; closing from the toggle hands focus back to the composer. */
export function useNativeChatComposeControls(
  draftScopeKey: string,
  inputRef: RefObject<NativeChatComposerInput | null>
): NativeChatComposeControls {
  // Tied to the draft scope it opened in, so a panel never inserts into another chat's composer.
  const [compose, setCompose] = useState<{
    scope: string
    target: NativeChatComposeTarget
  } | null>(null)
  const composeTarget = compose?.scope === draftScopeKey ? compose.target : null
  const toggleCompose = useLatestHandler(() => {
    if (composeTarget) {
      setCompose(null)
      inputRef.current?.focus()
    } else {
      setCompose({ scope: draftScopeKey, target: nativeChatComposeTarget(inputRef.current) })
    }
  })
  const closeCompose = useLatestHandler(() => setCompose(null))
  return { composeTarget, toggleCompose, closeCompose }
}
