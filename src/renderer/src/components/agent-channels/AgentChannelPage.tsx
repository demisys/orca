import { useMemo, useRef, useState } from 'react'
import { Ellipsis, Hash, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useNativeChatStoreAppearanceStyle } from '../native-chat/appearance/use-native-chat-store-appearance-style'
import type { NativeChatComposerInput } from '../native-chat/composer/editor/native-chat-composer-input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { useAppStoreEntry, useAppStoreKey } from '@/store/use-app-store-keys'
import {
  addressKey,
  type AgentChannel,
  type ChannelMember
} from '../../../../shared/agent-session/agent-channels'
import { useChannelCatalog } from './channel-catalog'
import { useChannelStatuses, markChannelRead, isUnread } from './channel-status'
import { ChannelHistoryReader, type ChannelHistory } from './channel-history'
import { useChannelPeers } from './channel-peers'
import { ChannelMemberDialog } from './ChannelMemberDialog'
import { ChannelActivity, MemberStrip } from './ChannelActivity'
import { ChannelComposer } from './ChannelComposer'
import { ChannelThread } from './ChannelThread'

function ChannelMenu({ channel }: { channel: AgentChannel }) {
  const t = useTranslate()
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const [name, setName] = useState(channel.name)
  const nameTaken = useAppStoreKey('agentChannels', (channels) =>
    channels.some((c) => c.id !== channel.id && c.name.toLowerCase() === name.trim().toLowerCase())
  )
  const rename = t('channels.rename', 'Rename channel')
  const remove = t('channels.delete', 'Delete channel')
  const options = t('channels.options', 'Channel options')
  const title = dialog === 'rename' ? rename : remove
  function submit() {
    if (!dialog) {
      return
    }
    if (dialog === 'delete') {
      appStoreActions.updateAgentChannels((list) => list.filter((c) => c.id !== channel.id))
      const next = useAppStore.getState().agentChannels[0]
      if (next) {
        appStoreActions.openAgentChannel(next.id)
      } else {
        appStoreActions.setActiveView('terminal')
      }
    } else {
      appStoreActions.updateAgentChannels((list) =>
        list.map((c) => (c.id === channel.id ? { ...c, name: name.trim() } : c))
      )
    }
    setDialog(null)
  }
  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost-muted" size="icon-sm" aria-label={options}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{options}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setName(channel.name)
              setDialog('rename')
            }}
          >
            {rename}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
            {remove}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setDialog(null)
            }
          }}
        >
          <DialogContent size="confirm">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {dialog === 'rename'
                  ? t('channels.name', 'Channel name')
                  : t(
                      'channels.noDelete',
                      'This only changes the channel. The original chats will stay open.'
                    )}
              </DialogDescription>
            </DialogHeader>
            {dialog === 'rename' && (
              <Input
                maxLength={80}
                aria-label={rename}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
            <DialogFooter>
              <Button size="sm" variant="outline" onClick={() => setDialog(null)}>
                {t('channels.cancel', 'Cancel')}
              </Button>
              <Button
                size="sm"
                variant={dialog === 'rename' ? 'default' : 'destructive'}
                disabled={dialog === 'rename' && (!name.trim() || nameTaken)}
                onClick={submit}
              >
                {title}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

function Channel({ channel }: { channel: AgentChannel }) {
  const t = useTranslate()
  const appearance = useNativeChatStoreAppearanceStyle()
  const catalog = useChannelCatalog()
  const statuses = useChannelStatuses(channel.members)
  const peers = useChannelPeers(channel)
  const stamps = useAppStoreEntry('agentChannelReadStamps', channel.id)
  const [overview, setOverview] = useState(false)
  const [adding, setAdding] = useState(false)
  const [thread, setThread] = useState<string | null>(null)
  const input = useRef<NativeChatComposerInput>(null)
  const confirm = useConfirmationDialog()
  const [history, setHistory] = useState<Record<string, ChannelHistory>>({})
  const [threadWidth, setThreadWidth] = useState(480)
  const rows = useMemo(
    () =>
      channel.members.map((member) => {
        const key = addressKey(member)
        const chat = catalog.chats.get(key)
        const status = chat ? statuses.get(key) : undefined
        return {
          member,
          chat,
          status,
          history: history[key]?.peers === peers ? history[key] : undefined,
          unread: isUnread(member, status, stamps)
        }
      }),
    [channel.members, catalog.chats, statuses, history, stamps, peers]
  )
  const active = rows.find((r) => addressKey(r.member) === thread)
  const actions = {
    onReply: (member: ChannelMember) => {
      const draft = useAppStore.getState().channelDrafts[channel.id]
      if (draft?.sending) {
        return
      }
      appStoreActions.setChannelDraft(channel.id, {
        text: draft?.text ?? '',
        references: draft?.references,
        recipients: [member]
      })
      input.current?.focus()
    },
    onRemove: async (member: ChannelMember) => {
      const title = t('channels.remove', 'Remove @{{name}}', { name: member.alias })
      const confirmed = await confirm({
        title,
        description: t(
          'channels.noDelete',
          'This only changes the channel. The original chats will stay open.'
        ),
        confirmLabel: title,
        confirmVariant: 'destructive'
      })
      if (!confirmed) {
        return
      }
      const key = addressKey(member)
      const keep = (m: ChannelMember) => addressKey(m) !== key
      appStoreActions.updateAgentChannels((list) =>
        list.map((c) => (c.id === channel.id ? { ...c, members: c.members.filter(keep) } : c))
      )
      setThread((current) => (current === key ? null : current))
      const draft = useAppStore.getState().channelDrafts[channel.id]
      if (draft && !draft.sending && draft.recipients.some((m) => !keep(m))) {
        appStoreActions.setChannelDraft(channel.id, {
          text: draft.text,
          references: draft.references,
          recipients: draft.recipients.filter(keep)
        })
      }
    },
    onOpen: (member: ChannelMember) => {
      setThread(addressKey(member))
      markChannelRead(
        channel.id,
        rows.filter((r) => r.member === member)
      )
    }
  }
  const add = t('channels.add', 'Add agent')
  return (
    <div className="@container h-full min-h-0 w-full min-w-0 bg-background text-foreground">
      <div className="flex h-full min-h-0 @max-[640px]:flex-col">
        <div className="@container/channel flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b px-3 py-2">
            <Hash className="size-4 shrink-0 text-muted-foreground" />
            <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{channel.name}</h1>
            <Tabs
              value={overview ? 'agents' : 'conversation'}
              className="@max-[440px]/channel:order-last @max-[440px]/channel:w-full"
              onValueChange={(value) => setOverview(value === 'agents')}
            >
              <TabsList size="segmented">
                <TabsTrigger value="conversation">
                  {t('channels.conversation', 'Conversation')}
                </TabsTrigger>
                <TabsTrigger value="agents">{t('channels.agents', 'Agents')}</TabsTrigger>
              </TabsList>
            </Tabs>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={add}
                  onClick={() => setAdding(true)}
                >
                  <Plus />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{add}</TooltipContent>
            </Tooltip>
            <ChannelMenu channel={channel} />
          </header>
          {rows.map(
            ({ member, status }) =>
              status && (
                <ChannelHistoryReader
                  peers={peers}
                  key={addressKey(member)}
                  channel={channel}
                  member={member}
                  status={status}
                  setHistory={setHistory}
                />
              )
          )}
          {rows.length ? (
            <>
              {!overview && <MemberStrip rows={rows} onOpen={actions.onOpen} />}
              <div
                className="native-chat-appearance flex min-h-0 flex-1 flex-col bg-chat-pane"
                style={appearance}
              >
                <ChannelActivity
                  key={String(overview)}
                  channel={channel}
                  rows={rows}
                  overview={overview}
                  {...actions}
                />
                <ChannelComposer
                  channel={channel}
                  catalog={catalog}
                  statuses={statuses}
                  input={input}
                />
              </div>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <Hash className="size-6 text-muted-foreground" />
              <h2 className="text-sm font-semibold">
                {t('channels.empty', 'Add your first agent')}
              </h2>
              <p className="max-w-sm text-sm text-muted-foreground">
                {t(
                  'channels.intro',
                  'Bring existing chats together or start a new one. Each agent keeps its own workspace and conversation.'
                )}
              </p>
              <Button size="sm" onClick={() => setAdding(true)}>
                <Plus />
                {add}
              </Button>
            </div>
          )}
        </div>
        {active?.chat && active.status && (
          <ChannelThread
            key={thread}
            chat={active.chat}
            width={threadWidth}
            setWidth={setThreadWidth}
            alias={active.member.alias}
            onClose={() => setThread(null)}
          />
        )}
      </div>
      {adding && (
        <ChannelMemberDialog channel={channel} catalog={catalog} onClose={() => setAdding(false)} />
      )}
    </div>
  )
}

export default function AgentChannelPage() {
  const t = useTranslate()
  const id = useAppStoreKey('selectedChannelId')
  const channel = useAppStoreKey(
    'agentChannels',
    (channels) => channels.find((c) => c.id === id) ?? channels[0]
  )
  return channel ? (
    <Channel key={channel.id} channel={channel} />
  ) : (
    <div className="m-auto text-sm text-muted-foreground">
      {t('channels.none', 'Create a channel in the sidebar to get started.')}
    </div>
  )
}
