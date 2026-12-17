// @protected-copy: distinguish references from recipients and confirm broadcasts.
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ArrowUp, AtSign, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useImeEnterGestureOwnership } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { channelDraftScopeKey } from '../native-chat/drafts/native-chat-draft-scope'
import { NativeChatComposerDraftNotSavedIcon } from '../native-chat/drafts/NativeChatComposerDraftNotSavedIcon'
import { useNativeChatComposerDraftUnsaved } from '../native-chat/drafts/use-native-chat-draft-unsaved'
import { NativeChatPromptEditor } from '../native-chat/composer/editor/NativeChatPromptEditor'
import type { NativeChatComposerInput } from '../native-chat/composer/editor/native-chat-composer-input'
import { useNativeChatComposerDrawers } from '../native-chat/composer/editor/use-native-chat-composer-drawers'
import { NativeChatComposeButton } from '../native-chat/composer/compose-panel/NativeChatComposeButton'
import { NativeChatComposerPrimaryButton } from '../native-chat/composer/controls/NativeChatComposerPrimaryButton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import type { ChannelDraft } from '@/store/slices/ui/ui-slice-agent-channels'
import {
  addressKey,
  type AgentChannel,
  type ChannelMember
} from '../../../../shared/agent-session/agent-channels'
import {
  channelReferenceQuery,
  containsRecipient,
  resolveChannelMentions,
  selectedMembers
} from './channel-mentions'
import { ChannelBroadcastConfirmation } from './ChannelBroadcastConfirmation'
import { unroutableReference } from './channel-routing'
import { channelRouteError, sendChannelDraft } from './channel-delivery'
import { chatTitle, chatDetail, workspaceKey, type ChannelCatalog } from './channel-catalog'
import type { useChannelStatuses } from './channel-status'

// Apply restored drafts and recipient edits without moving focus or resetting the caret on each key.
function syncChannelEditor(input: NativeChatComposerInput | null, text: string) {
  if (input && input.value !== text) {
    input.value = text
  }
}

const emptyDraft: ChannelDraft = { text: '', recipients: [] }

export function ChannelComposer({
  channel,
  catalog,
  statuses,
  input
}: {
  channel: AgentChannel
  catalog: ChannelCatalog
  statuses: ReturnType<typeof useChannelStatuses>
  input: RefObject<NativeChatComposerInput | null>
}) {
  const t = useTranslate()
  const draftScopeKey = channelDraftScopeKey(channel.id)
  const unsaved = useNativeChatComposerDraftUnsaved(draftScopeKey)
  useLayoutEffect(() => appStoreActions.watchChannelDraft(channel.id), [channel.id])
  const draft = useAppStoreEntry('channelDrafts', channel.id) ?? emptyDraft
  const { recipients, references, text, sending, error, notice } = draft
  const ime = useImeEnterGestureOwnership()
  const menu = useRef<HTMLDivElement>(null)
  const drawers = useNativeChatComposerDrawers({
    draftScopeKey,
    inputRef: input,
    dockTabId: undefined,
    disabled: !!sending,
    canCompose: !sending
  })
  const [choosing, setChoosing] = useState<'recipient' | ReturnType<typeof channelReferenceQuery>>(
    null
  )
  const [highlight, setHighlight] = useState(0)
  const [confirmation, setConfirmation] = useState<ChannelDraft | null>(null)
  const available = (m: ChannelMember) =>
    containsRecipient(channel.members, m) &&
    catalog.chats.has(addressKey(m)) &&
    statuses.has(addressKey(m))
  const query = /^\s*@([^\s]*)/.exec(text)
  const candidates = channel.members.filter((m) => !containsRecipient(recipients, m))
  const inline = choosing !== 'recipient' ? choosing : null
  const filter = inline?.alias ?? query?.[1].toLowerCase() ?? ''
  const options = [
    ...(inline ? channel.members : candidates).map((m) => ({ name: m.alias, members: [m] })),
    ...(!inline && candidates.length && channel.members.length > 1
      ? [{ name: 'everyone', members: channel.members }]
      : [])
  ].filter((o) => o.name.toLowerCase().startsWith(filter))
  const showMenu =
    !!choosing && options.length > 0 && !options.some((o) => inline?.alias === o.name.toLowerCase())
  const missing = references?.find((peer) => !available(peer))
  const unsupported = unroutableReference(recipients, references ?? [])
  const routeError = missing
    ? t('channels.missingReference', 'Reference @{{name}} is unavailable. Remove or retype it.', {
        name: missing.alias
      })
    : unsupported
      ? channelRouteError(unsupported)
      : undefined
  const indirect = references?.filter((peer) => !containsRecipient(recipients, peer)) ?? []
  const hint = indirect.length
    ? t('channels.referenceHint', 'Reference only: {{names}}', {
        names: indirect.map((m) => `@${m.alias}`).join(', ')
      })
    : notice
  const enabled =
    !sending &&
    !routeError &&
    recipients.length > 0 &&
    recipients.every(available) &&
    !!text.trim() &&
    !query
  const sendLabel = t('channels.send', 'Send')
  const mentionLabel = t('channels.chooseRecipient', 'Choose recipient')
  const update = (next: ChannelDraft) => appStoreActions.setChannelDraft(channel.id, next)
  const change = useLatestHandler((editor: NativeChatComposerInput) => {
    if (ime.isComposing() || sending) {
      return
    }
    const next = resolveChannelMentions(editor.value, recipients, channel.members, references)
    update(next)
    setHighlight(0)
    setChoosing(
      next.text.trimStart().startsWith('@')
        ? 'recipient'
        : channelReferenceQuery(
            next.text,
            editor.selectionStart - (editor.value.length - next.text.length)
          )
    )
  })
  const select = useLatestHandler((editor: NativeChatComposerInput) => {
    if (inline && (editor.selectionStart !== inline.end || editor.selectionEnd !== inline.end)) {
      setChoosing(null)
    }
  })
  const startComposition = useLatestHandler(() => ime.setComposing(true))
  const finishComposition = useLatestHandler(() => {
    if (ime.isComposing()) {
      ime.reset()
      if (input.current) {
        change(input.current)
      }
    }
  })
  const blur = useLatestHandler(() => {
    finishComposition()
    setChoosing(null)
  })
  useLayoutEffect(() => {
    if (!ime.isComposing()) {
      syncChannelEditor(input.current, draft.text)
    }
  }, [draft, ime, input])
  function remove(member: ChannelMember) {
    update({ text, references, recipients: recipients.filter((r) => r !== member) })
    input.current?.focus()
  }
  function pick(members: ChannelMember[]) {
    if (inline) {
      const token = `@${members[0].alias} `
      const end = inline.end + (text[inline.end] === ' ' ? 1 : 0)
      const caret = inline.start + token.length
      input.current?.applyTextEdit?.({
        changes: [{ from: inline.start, to: end, text: token }],
        selection: { start: caret, end: caret }
      })
    } else {
      const rest = query ? text.slice(query[0].length).trimStart() : text
      update(
        resolveChannelMentions(
          rest,
          selectedMembers(recipients, members),
          channel.members,
          references
        )
      )
    }
    setChoosing(null)
    setHighlight(0)
    input.current?.focus()
  }
  function send() {
    if (!enabled) {
      return
    }
    setChoosing(null)
    if (recipients.length > 1) {
      setConfirmation(draft)
    } else {
      void sendChannelDraft(channel.id, draft)
    }
  }
  const keyDown = useLatestHandler((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (ime.isComposing() || ime.ownsKeyDown(e) || sending) {
      return
    }
    const last = recipients.at(-1)
    if (e.key === 'Backspace' && !text && last && !e.repeat) {
      e.preventDefault()
      remove(last)
      return
    }
    if (choosing && e.key === 'Escape') {
      e.preventDefault()
      setChoosing(null)
      return
    }
    if (showMenu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const next = (highlight + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      setHighlight(next)
      menu.current?.querySelectorAll('[data-current]')[next]?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (showMenu && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
      e.preventDefault()
      pick((options[highlight] ?? options[0]).members)
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  })
  function destination(m: ChannelMember, full = false) {
    const chat = catalog.chats.get(addressKey(m))
    if (!chat || !available(m)) {
      return t('channels.unavailableShort', 'Unavailable')
    }
    const ambiguous = channel.members.some(
      (other) => other.sessionId !== m.sessionId && workspaceKey(other) === workspaceKey(m)
    )
    return full || ambiguous ? `${chatTitle(chat)} · ${chatDetail(chat)}` : chat.label
  }
  return (
    <div
      data-composer-field=""
      className="@container/composer-field flex min-h-0 shrink-0 flex-col"
    >
      <div className="native-chat-composer-gutter flex min-h-0 flex-col pt-2 pb-4">
        <div className="relative mx-auto flex min-h-0 w-full max-w-(--chat-content-max-width) flex-col">
          {drawers.panels}
          <div className="relative">
            {showMenu && (
              <div
                ref={menu}
                className="scrollbar-sleek absolute inset-x-0 bottom-full z-10 mb-1 max-h-48 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-floating"
              >
                {inline && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    {t(
                      'channels.referencePicker',
                      'Reference an agent without sending them this prompt'
                    )}
                  </p>
                )}
                {options.map(({ name, members }, index) => (
                  <button
                    key={name}
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent data-[current=true]:bg-accent"
                    data-current={index === highlight}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(members)}
                  >
                    <span className="shrink-0 font-medium">@{name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {members.length === 1
                        ? destination(members[0])
                        : t('channels.all', 'All channel members')}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="native-chat-composer-card rounded-xl border border-chat-composer-border bg-chat-composer-surface p-1.5 shadow-xs">
              {recipients.length > 0 && (
                <div className="scrollbar-sleek flex max-h-28 flex-wrap gap-1 overflow-y-auto p-1">
                  {recipients.map((m) => (
                    <Tooltip key={addressKey(m)}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => remove(m)}
                          aria-label={t('channels.removeRecipient', 'Remove @{{name}}', {
                            name: m.alias
                          })}
                          className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-medium hover:bg-accent"
                        >
                          <span className="truncate">@{m.alias}</span>
                          {!available(m) && (
                            <span className="text-muted-foreground">{destination(m)}</span>
                          )}
                          <X className="size-3 shrink-0" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>{destination(m, true)}</TooltipContent>
                    </Tooltip>
                  ))}
                </div>
              )}
              <NativeChatPromptEditor
                inputRef={input}
                initialValue={text}
                disabled={!!sending}
                isComposing={ime.isComposing}
                onCompositionStart={startComposition}
                onCompositionEnd={finishComposition}
                onBlur={blur}
                className="scrollbar-sleek max-h-[calc(8lh+0.5rem)] min-h-12 w-full overflow-y-auto bg-transparent px-2 py-1 text-sm text-chat-foreground-strong outline-none pointer-coarse:min-h-14"
                aria-label={t('channels.message', 'Message channel')}
                placeholder={
                  recipients.length
                    ? t('channels.write', 'Write a message…')
                    : t('channels.mention', 'Type @ to choose a recipient…')
                }
                onChange={change}
                onSelect={select}
                onKeyDownCapture={keyDown}
              />
              <div className="flex items-center gap-1 pt-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon-sm"
                      variant="ghost-muted"
                      aria-label={mentionLabel}
                      onMouseDown={(e) => e.preventDefault()}
                      disabled={sending || !candidates.length}
                      onClick={() => {
                        setChoosing(choosing === 'recipient' ? null : 'recipient')
                        setHighlight(0)
                        input.current?.focus()
                      }}
                    >
                      <AtSign />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{mentionLabel}</TooltipContent>
                </Tooltip>
                {drawers.actions.onCompose && (
                  <NativeChatComposeButton onCompose={drawers.actions.onCompose} />
                )}
                <NativeChatComposerDraftNotSavedIcon shown={unsaved} />
                <div role="status" className="min-w-0 flex-1 text-xs text-muted-foreground">
                  {routeError ??
                    error ??
                    (sending
                      ? t('channels.sending', 'Sending…')
                      : query && !options.length
                        ? t('channels.noRecipient', 'No matching recipient')
                        : hint && (
                            <p title={hint} className="truncate">
                              {hint}
                            </p>
                          ))}
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <NativeChatComposerPrimaryButton
                      focusComposer={() => input.current?.focus()}
                      disabled={!enabled}
                      aria-label={sendLabel}
                      onClick={send}
                    >
                      <ArrowUp />
                    </NativeChatComposerPrimaryButton>
                  </TooltipTrigger>
                  <TooltipContent>{sendLabel}</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>
        </div>
      </div>
      {confirmation && (
        <ChannelBroadcastConfirmation
          confirmation={confirmation}
          destination={destination}
          disabled={!enabled || confirmation !== draft}
          onClose={() => setConfirmation(null)}
          onSend={() => void sendChannelDraft(channel.id, confirmation)}
        />
      )}
    </div>
  )
}
