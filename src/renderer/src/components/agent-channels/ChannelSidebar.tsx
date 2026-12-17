import { useState } from 'react'
import { Hash, Plus } from 'lucide-react'
import { SidebarSectionHeader } from '../sidebar/SidebarSectionHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreEntry, useAppStoreKey, useAppStoreFields } from '@/store/use-app-store-keys'
import { useShallow } from '@/store/shallow'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { hasOpenChat } from './channel-catalog'
import { appStoreActions } from '@/store/actions'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { addressKey, type AgentChannel } from '../../../../shared/agent-session/agent-channels'
import { isUnread, useChannelStatuses } from './channel-status'

const group = 'agent-channels'

function ChannelRow({
  channel,
  onOpen,
  active
}: {
  channel: AgentChannel
  onOpen: () => void
  active: boolean
}) {
  const openMembers = useAppStoreFields(
    [...workspaceOwnerKeys, 'unifiedTabsByWorktree'],
    useShallow((state) => channel.members.filter((member) => hasOpenChat(state, member)))
  )
  const statuses = useChannelStatuses(openMembers)
  const stamps = useAppStoreEntry('agentChannelReadStamps', channel.id)
  const unread = openMembers.filter((m) => isUnread(m, statuses.get(addressKey(m)), stamps)).length
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? 'page' : undefined}
      className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground"
    >
      <Hash className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{channel.name}</span>
      {unread > 0 && (
        <span className="ml-auto rounded-full bg-primary px-1.5 text-2xs font-medium text-primary-foreground tabular-nums">
          {unread}
        </span>
      )}
    </button>
  )
}

export function ChannelSidebar({ onOpen }: { onOpen: () => void }) {
  const t = useTranslate()
  const channels = useAppStoreKey('agentChannels')
  const selected = useAppStoreKey('selectedChannelId')
  const visible = useAppStoreKey('activeView', (v) => v === 'channels')
  const collapsed = useAppStoreKey('collapsedGroups', (g) => g.has(group))
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const create = t('channels.create', 'Create channel')
  const valid =
    name.trim() && !channels.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())
  function open(id: string) {
    onOpen()
    appStoreActions.openAgentChannel(id)
  }
  return (
    <>
      <SidebarSectionHeader
        title={t('channels.title', 'Channels')}
        sectionId={group}
        fold={{
          collapsed,
          disabled: !channels.length,
          label: collapsed
            ? t('channels.expand', 'Expand channels')
            : t('channels.collapse', 'Collapse channels'),
          onToggle: () => appStoreActions.toggleCollapsedGroup(group)
        }}
        actions={
          <Popover open={adding} onOpenChange={setAdding}>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button variant="ghost-muted" size="icon-xs" aria-label={create}>
                    <Plus />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>{create}</TooltipContent>
            </Tooltip>
            <PopoverContent align="start" className="w-64">
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!valid) {
                    return
                  }
                  const id = createNonSecureContextUuid()
                  appStoreActions.updateAgentChannels((list) => [
                    ...list,
                    { id, name: name.trim(), members: [] }
                  ])
                  if (collapsed) {
                    appStoreActions.toggleCollapsedGroup(group)
                  }
                  setName('')
                  setAdding(false)
                  open(id)
                }}
              >
                <label className="space-y-2 text-sm font-medium">
                  {t('channels.name', 'Channel name')}
                  <Input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <Button className="self-end" size="sm" type="submit" disabled={!valid}>
                  {create}
                </Button>
              </form>
            </PopoverContent>
          </Popover>
        }
      />
      {!collapsed && channels.length > 0 && (
        <div className="scrollbar-sleek max-h-[25%] shrink-0 overflow-y-auto px-2">
          {channels.map((channel) => (
            <ChannelRow
              key={channel.id}
              channel={channel}
              active={visible && channel.id === (selected ?? channels[0].id)}
              onOpen={() => open(channel.id)}
            />
          ))}
        </div>
      )}
    </>
  )
}
