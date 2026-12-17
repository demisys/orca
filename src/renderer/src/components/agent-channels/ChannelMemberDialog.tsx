import { useMemo, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { workspaceKindForWorktreeId } from '../../../../shared/agent-launch/contracts/workspace-launch-kind'
import {
  agentDetectionTargetForHost,
  useAgentDetectionTargetForWorktree
} from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import { useAgentMenuObservation } from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'
import { agentMenuRowSupportsChat } from '../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import { listAgentMenuRows } from '../../../../shared/agent-launch/picker/agent-launch-picker-listing'
import { addressKey, type AgentChannel } from '../../../../shared/agent-session/agent-channels'
import { chatTitle, chatDetail, type ChannelCatalog } from './channel-catalog'
import { addChannelMember, aliasAvailable } from './channel-invitation'

export function ChannelMemberDialog({
  channel,
  catalog,
  onClose
}: {
  channel: AgentChannel
  catalog: ChannelCatalog
  onClose: () => void
}) {
  const t = useTranslate()
  const [launch, setLaunch] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [selected, setSelected] = useState('')
  const [provider, setProvider] = useState('')
  const [alias, setAlias] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const options = launch
    ? [...catalog.workspaces].map(([key, w]) => ({ key, title: w.label, detail: w.path }))
    : [...catalog.chats]
        .filter(([key]) => !channel.members.some((member) => addressKey(member) === key))
        .map(([key, chat]) => ({ key, title: chatTitle(chat), detail: chatDetail(chat) }))
  const choice = options.find((o) => o.key === selected)
  const workspace = catalog.workspaces.get(selected)
  const worktreeId = workspace?.worktreeId ?? null
  const host = workspace?.executionHostId
  const contextual = useAgentDetectionTargetForWorktree(host === 'local' ? worktreeId : null)
  const selectedTarget = useMemo(
    () => agentDetectionTargetForHost(workspace?.executionHostId, workspace?.worktreeId),
    [workspace]
  )
  const detection = host === 'local' && contextual?.kind === 'local' ? contextual : selectedTarget
  // A bare workspace ID resolves to the focused twin. Pin the menu to the selected host instead.
  const { model } = useAgentMenuObservation(
    workspace
      ? {
          workspace: {
            kind: workspaceKindForWorktreeId(workspace.worktreeId),
            executionHostId: host,
            repoId: workspace.repoId
          }
        }
      : null,
    !!workspace,
    detection
  )
  const providers =
    workspace && model.state === 'settled'
      ? listAgentMenuRows(model.rows)
          .filter(
            (row) =>
              row.executionHostId === workspace.executionHostId &&
              agentMenuRowSupportsChat(row) &&
              !(row.kind === 'chat' && row.setup)
          )
          .map((row) => row.agent)
      : []
  const agent = providers.find((p) => p === provider)
  const available = aliasAvailable(channel, alias)
  const chat = catalog.chats.get(selected)
  const invitation = launch ? workspace && agent && { workspace, agent } : chat && { chat }
  const valid = !!choice && available && !!invitation
  const add = t('channels.add', 'Add agent')
  const start = t('channels.launch', 'New agent')
  const pick = launch
    ? t('channels.chooseWorkspace', 'Choose workspace')
    : t('channels.chooseChat', 'Choose an open chat')
  function switchMode(mode: string) {
    setLaunch(mode === 'new')
    setSelected('')
    setProvider('')
    setError('')
  }
  async function submit() {
    if (!valid || busy) {
      return
    }
    setBusy(true)
    setError('')
    const outcome = await addChannelMember(channel.id, alias, invitation).catch(() => 'failed')
    setBusy(false)
    if (outcome === 'failed') {
      setError(
        launch
          ? t(
              'channels.launchFailed',
              'Could not confirm the launch. Check the workspace before trying again.'
            )
          : t('channels.missing', 'This chat is no longer available.')
      )
      return
    }
    if (outcome === 'not-opened') {
      switchMode('chat')
      setError(
        t(
          'channels.notOpened',
          'Chat created, but the tab could not open. Check the workspace before adding it again.'
        )
      )
      return
    }
    if (outcome === 'changed') {
      toast.error(
        t('channels.changed', 'Channel changed. Check the workspace and add the chat again.')
      )
    }
    onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent size="form" busy={busy}>
        <DialogHeader>
          <DialogTitle>
            {add} · #{channel.name}
          </DialogTitle>
          <DialogDescription>
            {t(
              'channels.independent',
              'Each chat keeps its own history and permissions. Messages are never shared automatically.'
            )}
          </DialogDescription>
        </DialogHeader>
        <Tabs value={launch ? 'new' : 'chat'} onValueChange={switchMode}>
          <TabsList size="segmented">
            <TabsTrigger disabled={busy} value="chat">
              {t('channels.existing', 'Existing chat')}
            </TabsTrigger>
            <TabsTrigger disabled={busy} value="new">
              {start}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Popover open={choosing} onOpenChange={setChoosing}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className="h-auto min-h-9 justify-between text-left"
              disabled={busy}
            >
              <span className="min-w-0">
                <span className="block truncate">{choice?.title ?? pick}</span>
                {choice && (
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {choice.detail}
                  </span>
                )}
              </span>
              <ChevronDown />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" tone="panel" className="w-(--radix-popover-trigger-width)">
            <Command>
              <CommandInput placeholder={pick} />
              <CommandList>
                <CommandEmpty>{t('channels.noMatches', 'No matches')}</CommandEmpty>
                {options.map(({ key, title, detail }) => (
                  <CommandItem
                    title={`${title} · ${detail}`}
                    key={key}
                    value={key}
                    keywords={[title, detail]}
                    onSelect={() => {
                      setSelected(key)
                      setChoosing(false)
                      setProvider('')
                      setError('')
                    }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{detail}</span>
                    </span>
                    {key === selected && <Check />}
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {launch && workspace && (
          <Select
            disabled={busy || !providers.length}
            value={agent ?? ''}
            onValueChange={setProvider}
          >
            <SelectTrigger className="w-full">
              <SelectValue
                placeholder={
                  model.state === 'loading'
                    ? t('channels.loadingAgents', 'Checking installed agents…')
                    : !providers.length
                      ? t('channels.noAgents', 'No installed chat agents available')
                      : t('channels.provider', 'Choose agent')
                }
              />
            </SelectTrigger>
            <SelectContent>
              {providers.map((p) => (
                <SelectItem value={p} key={p}>
                  {structuredAgentLabel(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <label className="space-y-2 text-sm font-medium">
          {t('channels.alias', 'Channel alias')}
          <Input
            value={alias}
            maxLength={36}
            disabled={busy}
            placeholder={t('channels.aliasExample', 'e.g. iOS')}
            onChange={(e) => setAlias(e.target.value.replace(/^@/, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                void submit()
              }
            }}
          />
        </label>
        {!!alias && !available && (
          <p className="text-xs text-muted-foreground">
            {t(
              'channels.invalidAlias',
              'Use a unique alias with letters, numbers, underscores or dashes. @everyone is reserved.'
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>
            {t('channels.cancel', 'Cancel')}
          </Button>
          <Button size="sm" disabled={!valid || busy} onClick={() => void submit()}>
            {launch ? t('channels.launchAdd', 'Launch and add') : add}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
