import type { ChannelMember } from '../../../../../shared/agent-session/agent-channels'
import { persistedUIValuesEqual } from '../../../../../shared/collections/persisted-ui-equality'
import {
  installNativeChatDraftRecord,
  nextSavedAt,
  notifyScope,
  records
} from './native-chat-composer-draft-memory'
import {
  trackNativeChatDraftWrite,
  publishNativeChatDraftWrite,
  markScopeRefused
} from './native-chat-composer-draft-persistence'
import {
  nativeChatComposerDraftStorage,
  parseStoredNativeChatComposerDraft,
  type StoredNativeChatComposerDraft
} from './native-chat-composer-draft-storage'

/** Only the exact draft that was sent can lose recipients, even before a peer's broadcast arrives. */
export function applyChannelReceipt(
  scopeKey: string,
  sent: { text: string; recipients: ChannelMember[]; references?: ChannelMember[] },
  remaining: ChannelMember[]
): boolean {
  const current = records.get(scopeKey)
  if (
    !current ||
    current.text !== sent.text ||
    current.channelRecipients !== sent.recipients ||
    current.channelReferences !== sent.references
  ) {
    return false
  }
  if (remaining === sent.recipients) {
    return true
  }
  const at = nextSavedAt()
  const draft = remaining.length
    ? { ...current, savedAt: at, channelRecipients: remaining }
    : undefined
  installNativeChatDraftRecord(scopeKey, draft)
  notifyScope(scopeKey)
  let conflict: StoredNativeChatComposerDraft | null | undefined
  const written = nativeChatComposerDraftStorage()
    .update(scopeKey, (stored) => {
      const before = parseStoredNativeChatComposerDraft(stored)
      if (
        before?.savedAt !== current.savedAt ||
        before.text !== current.text ||
        !persistedUIValuesEqual(before.channelReferences, current.channelReferences) ||
        !persistedUIValuesEqual(before.channelRecipients, current.channelRecipients)
      ) {
        conflict = before
        return undefined
      }
      return draft ?? null
    })
    .then(
      () => {
        if (conflict === undefined) {
          publishNativeChatDraftWrite(scopeKey, at)
        } else if (records.get(scopeKey) === draft) {
          installNativeChatDraftRecord(scopeKey, conflict ?? undefined)
          notifyScope(scopeKey)
        }
        return true
      },
      (error: unknown) => {
        if (records.get(scopeKey) === draft) {
          markScopeRefused(scopeKey, error)
        }
        return false
      }
    )
  trackNativeChatDraftWrite(scopeKey, written)
  return true
}
