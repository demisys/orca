import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { tabBarTerminalEntries } from '../../../../../shared/workspace-layout/chat-dock-terminal'

export type TabBarMirroredTerminals<E> = {
  /** Mirrored terminals that get a tab-bar entry, in host order. */
  entries: E[]
  firstId: string | undefined
  /** The id when that terminal is shown in the tab bar, so focus never lands on a docked shell. */
  shown: (id: string | null | undefined) => string | null
}

/** A docked shell portals into its chat, so it gets no tab-bar entry while that chat is open. */
export function tabBarMirroredTerminals<E extends { tab: Pick<TerminalTab, 'id' | 'chatDock'> }>(
  entries: readonly E[],
  chatTabs: readonly Pick<Tab, 'id' | 'entityId'>[]
): TabBarMirroredTerminals<E> {
  const visible = tabBarTerminalEntries(entries, chatTabs)
  const ids = new Set(visible.map((entry) => entry.tab.id))
  return {
    entries: visible,
    firstId: visible[0]?.tab.id,
    shown: (id) => (id && ids.has(id) ? id : null)
  }
}
