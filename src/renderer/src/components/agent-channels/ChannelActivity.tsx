import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  CircleAlert,
  CircleCheck,
  Clock3,
  LoaderCircle,
  MessageCircleQuestion,
  PanelRightOpen,
  Reply,
  ShieldQuestion,
  Unplug,
  UserMinus
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { AgentSessionStatusSummary } from '../../../../shared/agent-session/agent-session-wire'
import {
  addressKey,
  type AgentChannel,
  type ChannelMember
} from '../../../../shared/agent-session/agent-channels'
import { cn } from '@/lib/class-names'
import { NativeChatTypedByTag, useOtherPersonTypist } from '../native-chat/NativeChatTypedByTag'
import { ChannelReplyDetails } from './ChannelReplyDetails'
import type { ChannelChat } from './channel-catalog'
import { markChannelRead } from './channel-status'
import { historyRevision, type ChannelHistory, type ChannelMessage } from './channel-history'

const messageTime = { hour: '2-digit', minute: '2-digit' } as const
const messageDateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

export type MemberActivity = {
  member: ChannelMember
  unread: boolean
  chat?: ChannelChat
  status?: AgentSessionStatusSummary
  history?: ChannelHistory
}
export type MemberActions = {
  onReply: (member: ChannelMember) => void
  onOpen: (member: ChannelMember) => void
  onRemove: (member: ChannelMember) => void
}

function activity(status: AgentSessionStatusSummary | undefined, t: Translate) {
  if (!status) {
    return {
      Icon: Unplug,
      label: t('channels.unavailableShort', 'Unavailable'),
      detail: t('channels.offline', 'Check the original chat and host connection.')
    }
  }
  const approval = status.awaitsApproval
  if (approval) {
    return {
      Icon: ShieldQuestion,
      needsInput: true,
      label: t('channels.approval', 'Approval needed'),
      detail: [approval.tool, approval.input].filter(Boolean).join(' · ')
    }
  }
  const question = status.awaitsBlockingQuestion ?? status.awaitsQuestion
  if (question || status.awaitsAnswer || status.status === 'attention') {
    return {
      Icon: MessageCircleQuestion,
      needsInput: true,
      label: t('channels.attention', 'Needs you'),
      detail: question?.text ?? t('channels.needsInput', 'Open the session to respond.')
    }
  }
  if (status.status === 'working') {
    return { Icon: LoaderCircle, label: t('channels.working', 'Working') }
  }
  if (status.turnOutcome === 'failure') {
    return {
      Icon: CircleAlert,
      label: t('channels.failure', 'Failed'),
      detail: t('channels.failureMessage', 'The last request failed. Open the session for details.')
    }
  }
  if (status.turnOutcome === 'interruption' || status.turnOutcome === 'unconfirmed') {
    return {
      Icon: CircleAlert,
      label: t('channels.interruption', 'Interrupted'),
      detail: t('channels.interruptedMessage', 'The last request did not finish normally.')
    }
  }
  if (status.turnOutcome === 'success') {
    return { Icon: CircleCheck, label: t('channels.completed', 'Completed') }
  }
  return { Icon: Clock3, label: t('channels.idle', 'Idle') }
}

export function MemberStrip({
  rows,
  onOpen
}: {
  rows: MemberActivity[]
  onOpen: MemberActions['onOpen']
}) {
  const t = useTranslate()
  return (
    <div className="scrollbar-sleek flex shrink-0 gap-1 overflow-x-auto border-b px-2 py-1.5">
      {rows.map(({ member, status, chat, unread }) => {
        const { Icon, label, needsInput } = activity(status, t)
        return (
          <button
            type="button"
            key={addressKey(member)}
            disabled={!chat || !status}
            onClick={() => onOpen(member)}
            title={chat?.label}
            className="flex max-w-52 shrink-0 items-center gap-2 rounded-md px-2 py-1 text-left enabled:cursor-pointer enabled:hover:bg-accent disabled:opacity-60"
          >
            <Icon
              className={cn(
                'size-4 shrink-0 text-muted-foreground',
                Icon === LoaderCircle && 'motion-safe:animate-spin',
                Icon === CircleAlert && 'text-destructive',
                needsInput && 'text-agent-question'
              )}
            />
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium">@{member.alias}</span>
              <span
                className={cn(
                  'block text-2xs',
                  needsInput ? 'text-agent-question-text' : 'text-muted-foreground'
                )}
              >
                {label}
              </span>
            </span>
            {unread && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
          </button>
        )
      })}
    </div>
  )
}

function Preview({ text, onExpand }: { text: string; onExpand: () => void }) {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  const long = text.length > 320 || text.split('\n', 6).length > 5
  return (
    <div className="min-w-0 text-sm leading-relaxed">
      <span className="whitespace-pre-wrap wrap-anywhere">
        {!expanded && long ? `${text.slice(0, 320).split('\n', 5).join('\n').trimEnd()}…` : text}
      </span>
      {long && (
        <Button
          aria-expanded={expanded}
          variant="link-muted"
          size="xs-tight"
          className="ml-1"
          onClick={() => {
            if (!expanded) {
              onExpand()
            }
            setExpanded(!expanded)
          }}
        >
          {expanded ? t('channels.less', 'Show less') : t('channels.more', 'Show more')}
        </Button>
      )}
    </div>
  )
}

function Message({
  row,
  message,
  overview,
  onExpand,
  onReply,
  onRemove,
  onOpen
}: {
  row: MemberActivity
  message: ChannelMessage
  overview: boolean
  onExpand: () => void
} & MemberActions) {
  const t = useTranslate()
  const { member, chat, status, unread } = row
  const user = message.kind === 'user'
  const typist = useOtherPersonTypist(message.typist)
  const { Icon, label, needsInput } = activity(status, t)
  const showAttention = needsInput && (overview || message.kind === 'attention')
  const blocked = showAttention && status?.status === 'attention'
  const remove = t('channels.remove', 'Remove @{{name}}', { name: member.alias })
  return (
    <article className="group min-w-0 py-3">
      <div className="mb-1 flex items-baseline gap-2 text-xs text-muted-foreground">
        {typist && <NativeChatTypedByTag typist={typist} />}
        <span className="max-w-[60%] shrink-0 truncate text-sm font-semibold text-foreground">
          {user && (typist ? '→ ' : `${t('channels.you', 'You')} → `)}@{member.alias}
        </span>
        <span className="flex-1 truncate" title={chat?.label}>
          {chat?.label ?? member.worktreeId}
        </span>
        {message.time > 0 && (
          <time
            className="shrink-0 text-2xs tabular-nums"
            title={uiDateTimeFormat(messageDateTime).format(message.time)}
          >
            {uiDateTimeFormat(messageTime).format(message.time)}
          </time>
        )}
        {overview && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label={remove}
                onClick={() => onRemove(member)}
              >
                <UserMinus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{remove}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {(overview || showAttention) && (
        <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
          <span
            className={cn(
              'inline-flex items-center gap-1',
              showAttention &&
                'rounded-md bg-agent-question/15 px-1.5 py-0.5 font-medium text-agent-question-text'
            )}
          >
            <Icon className={cn('size-3.5', showAttention && 'text-agent-question')} />
            {label}
          </span>
          {unread && (
            <span className="font-semibold text-foreground">
              · {t('channels.unread', 'Unread')}
            </span>
          )}
        </div>
      )}
      <div className={cn(message.kind === 'failure' && 'text-destructive')}>
        <Preview text={message.text} onExpand={onExpand} />
      </div>
      {(!user || overview) && chat && status && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {!blocked && (
            <Button size="xs" variant="ghost-muted" onClick={() => onReply(member)}>
              <Reply />
              {t('channels.reply', 'Reply')}
            </Button>
          )}
          <Button size="xs" variant="ghost-muted" onClick={() => onOpen(member)}>
            <PanelRightOpen />
            {t('channels.open', 'Open session')}
          </Button>
          {message.reply && <ChannelReplyDetails {...message.reply} />}
        </div>
      )}
    </article>
  )
}

function activityMessages(row: MemberActivity, overview: boolean, t: Translate): ChannelMessage[] {
  const { status, history } = row
  const { detail, needsInput } = activity(status, t)
  const messages = status ? [...(history?.messages ?? [])] : []
  const time = status?.statusStartedAt ?? status?.updatedAt ?? 0
  const last = messages.at(-1)
  if (!last && status?.status === 'idle' && status.lastAssistantMessage) {
    messages.push({ id: 'result', kind: 'assistant', time, text: status.lastAssistantMessage })
  }
  if (needsInput && detail) {
    const latest = messages.at(-1)
    if (latest?.kind === 'assistant' && latest.text === detail) {
      messages.pop()
    }
    messages.push({ id: 'status', kind: 'attention', time, text: detail })
  } else if (
    detail &&
    detail !== last?.text &&
    !(status?.turnOutcome === 'failure' && last?.kind === 'failure')
  ) {
    messages.push({
      id: 'status',
      kind: status?.turnOutcome === 'failure' ? 'failure' : 'assistant',
      time,
      text: detail
    })
  }
  if (history?.failed && status) {
    messages.push({
      id: 'history-error',
      kind: 'failure',
      time,
      text: t(
        'channels.historyFailed',
        'Could not load recent messages. Open the session to retry.'
      )
    })
  }
  if (!overview) {
    return messages
  }
  const latest = messages.at(-1)
  return [
    {
      id: 'overview',
      kind: latest?.kind === 'user' ? 'user' : 'assistant',
      typist: latest?.typist,
      time,
      text: (needsInput ? detail : latest?.text) ?? t('channels.noMessages', 'No messages yet.')
    }
  ]
}

export function ChannelActivity({
  channel,
  rows,
  overview,
  ...actions
}: { channel: AgentChannel; rows: MemberActivity[]; overview: boolean } & MemberActions) {
  const t = useTranslate()
  const scroll = useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = useState(true)
  const entries = rows.flatMap((row) =>
    activityMessages(row, overview, t).map((message) => ({ message, row }))
  )
  if (!overview) {
    entries.sort((a, b) => a.message.time - b.message.time)
  }
  useLayoutEffect(() => {
    const viewport = scroll.current
    if (!viewport || !pinned || overview) {
      return
    }
    const pin = () => {
      viewport.scrollTop = viewport.scrollHeight
    }
    pin()
    const observer = new ResizeObserver(pin)
    observer.observe(viewport)
    if (viewport.firstElementChild) {
      observer.observe(viewport.firstElementChild)
    }
    return () => observer.disconnect()
  }, [pinned, overview])
  useEffect(() => {
    if (!pinned || overview) {
      return
    }
    const read = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        markChannelRead(
          channel.id,
          rows.filter(
            (r) =>
              r.unread &&
              r.status &&
              r.history?.revision === historyRevision(r.status) &&
              !r.history.failed
          )
        )
      }
    }
    read()
    window.addEventListener('focus', read)
    document.addEventListener('visibilitychange', read)
    return () => {
      window.removeEventListener('focus', read)
      document.removeEventListener('visibilitychange', read)
    }
  }, [channel.id, rows, pinned, overview])
  return (
    <div
      className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-3 sm:px-4"
      ref={scroll}
      onScroll={(e) => {
        const el = e.currentTarget
        setPinned(el.scrollHeight - el.clientHeight - el.scrollTop < 24)
      }}
    >
      <div className={cn('mx-auto max-w-(--chat-content-max-width) py-2', overview && 'divide-y')}>
        {entries.map(({ row, message }) => (
          <Message
            key={addressKey(row.member) + message.id}
            row={row}
            message={message}
            overview={overview}
            onExpand={() => setPinned(false)}
            {...actions}
          />
        ))}
        {!entries.length && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t('channels.begin', 'Mention an agent to start a conversation.')}
          </p>
        )}
      </div>
    </div>
  )
}
