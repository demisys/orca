import { Activity, Suspense, useMemo } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { ActivityPortalContainer } from '@/components/ui/activity-portal-container'
import { NativeChatComposerEditorOwner } from '../../composer/editor/native-chat-composer-editor-owner'
import { NativeChatHostOutageOwner } from '../../host-access/native-chat-host-outage-owner'
import { NativeChatPaneLifetime } from '../ownership/native-chat-pane-lifetime'
import { NativeChatViewTabContext } from '../ownership/native-chat-view-memory'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { StructuredAgentSessionTab } from './native-chat-surface-slots'

const NativeChatView = lazy(() => import('../../NativeChatView'))

export function NativeChatTabContent({
  tab,
  groupId,
  target,
  isActive,
  isFocusedGroup,
  preparingHandoff = false
}: {
  tab: StructuredAgentSessionTab
  groupId: string | undefined
  target: RuntimeClientTarget
  isActive: boolean
  isFocusedGroup: boolean
  preparingHandoff?: boolean
}) {
  const owner = executionHostIdForStructuredTarget(target)
  const effectsConnected = isActive || preparingHandoff
  const conversationKey = `${owner}:${tab.entityId}`
  const viewTab = useMemo(
    () => ({ tabId: tab.id, worktreeId: tab.worktreeId, conversation: conversationKey }),
    [tab.id, tab.worktreeId, conversationKey]
  )
  return (
    <NativeChatViewTabContext value={viewTab}>
      <NativeChatPaneLifetime
        isVisible={effectsConnected}
        shown={isActive}
        conversationKey={conversationKey}
      >
        <NativeChatHostOutageOwner target={target}>
          <NativeChatComposerEditorOwner>
            <ActivityPortalContainer visible={isActive}>
              <Activity mode={effectsConnected ? 'visible' : 'hidden'}>
                <Suspense fallback={null}>
                  <NativeChatView
                    mode="structured"
                    tabId={tab.id}
                    groupId={groupId}
                    sessionId={tab.entityId}
                    agent={tab.agentSessionAgent}
                    isVisible={isActive}
                    isFocusedGroup={isFocusedGroup}
                    target={target}
                  />
                </Suspense>
              </Activity>
            </ActivityPortalContainer>
          </NativeChatComposerEditorOwner>
        </NativeChatHostOutageOwner>
      </NativeChatPaneLifetime>
    </NativeChatViewTabContext>
  )
}
