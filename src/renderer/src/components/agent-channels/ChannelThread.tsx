import { useMemo } from 'react'
import { X } from 'lucide-react'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { ChannelChat } from './channel-catalog'
import { NativeChatTabContent } from '../native-chat/pane/routing/NativeChatTabContent'

export function ChannelThread({
  chat,
  alias,
  width,
  setWidth,
  onClose
}: {
  chat: ChannelChat
  alias: string
  width: number
  setWidth: (width: number) => void
  onClose: () => void
}) {
  const t = useTranslate()
  const { tab, executionHostId } = chat
  const target = useMemo(
    () => structuredAgentSessionTargetForHost(executionHostId),
    [executionHostId]
  )
  const { containerRef, onResizeStart } = useSidebarResize<HTMLDivElement>({
    isOpen: true,
    width,
    setWidth,
    minWidth: 320,
    maxWidth: 1200,
    deltaSign: -1,
    measureStartSize: (el) => el.clientWidth,
    measureMaxSize: (el) => (el.parentElement?.clientWidth ?? 640) - 320
  })
  const close = t('channels.closeThread', 'Close session panel')
  if (!target) {
    return null
  }
  return (
    <div
      ref={containerRef}
      style={{ width }}
      className="relative flex min-h-0 min-w-0 flex-col border-l @min-[640px]:max-w-[calc(100%-320px)] @min-[640px]:shrink-0 @max-[640px]:h-1/2 @max-[640px]:w-full! @max-[640px]:border-t @max-[640px]:border-l-0"
    >
      <div
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-accent @max-[640px]:hidden"
        onMouseDown={onResizeStart}
      />
      <div className="flex min-h-12 items-center gap-2 border-b px-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">@{alias}</div>
          <div className="truncate text-xs text-muted-foreground">{chat.label}</div>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost-muted" size="icon-sm" aria-label={close} onClick={onClose}>
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{close}</TooltipContent>
        </Tooltip>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <NativeChatTabContent
          tab={tab}
          groupId={tab.groupId}
          target={target}
          isActive
          isFocusedGroup
        />
      </div>
    </div>
  )
}
