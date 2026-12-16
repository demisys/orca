import type { TerminalTab } from './terminal-tab-types'
import type { Tab } from './tab-groups/tab-types'

/** A chat names its docked shell by either its unified tab id or the entity behind it. */
export function isChatDockOwner(tab: Pick<Tab, 'id' | 'entityId'>, ownerTabId: string): boolean {
  return tab.id === ownerTabId || tab.entityId === ownerTabId
}

export function findChatDockOwnerTab<T extends Pick<Tab, 'id' | 'entityId'>>(
  unifiedTabs: readonly T[] | undefined,
  ownerTabId: string
): T | undefined {
  return unifiedTabs?.find((tab) => isChatDockOwner(tab, ownerTabId))
}

/** A dock has no group of its own. Its frame and PTYs follow the tab drawing its chat. */
export function tabIdForGroupOwnership(
  tabs: readonly Pick<Tab, 'id' | 'entityId'>[],
  tab: { id: string; terminal?: Pick<TerminalTab, 'chatDock'> }
): string {
  const dock = tab.terminal?.chatDock
  return (dock && findChatDockOwnerTab(tabs, dock.ownerTabId)?.id) ?? tab.id
}

/** Restored chats can have separate tab and entity IDs; either can be saved on a dock. */
export function chatDockOwnerIdentity(
  owner: Tab | undefined,
  requestedId: string
): Pick<Tab, 'id' | 'entityId'> {
  return owner?.contentType === 'terminal' ||
    owner?.contentType === 'agent-session' ||
    owner?.contentType === 'room'
    ? owner
    : { id: requestedId, entityId: requestedId }
}

/** A docked shell whose chat is still open in the same workspace; once the chat is gone it surfaces as a plain tab. */
export function isAttachedChatDock(
  tab: Pick<TerminalTab, 'chatDock'>,
  unifiedTabs: readonly Pick<Tab, 'id' | 'entityId'>[] | undefined
): boolean {
  return tab.chatDock !== undefined && !!findChatDockOwnerTab(unifiedTabs, tab.chatDock.ownerTabId)
}

/** Terminal entries that get a tab-bar entry; a terminal-backed chat among them can own a dock too. */
export function tabBarTerminalEntries<E extends { tab: Pick<TerminalTab, 'id' | 'chatDock'> }>(
  entries: readonly E[],
  chatTabs: readonly Pick<Tab, 'id' | 'entityId'>[]
): E[] {
  const owners = [
    ...chatTabs,
    ...entries.flatMap(({ tab }) => (tab.chatDock ? [] : [{ id: tab.id, entityId: tab.id }]))
  ]
  return entries.filter(({ tab }) => !isAttachedChatDock(tab, owners))
}

/** The first terminal a user can see in the tab bar; docked shells never receive workspace commands. */
export function firstTabBarTerminal<T extends { chatDock?: unknown }>(
  tabs: readonly T[] | undefined
): T | undefined {
  return tabs?.find((tab) => !tab.chatDock)
}
