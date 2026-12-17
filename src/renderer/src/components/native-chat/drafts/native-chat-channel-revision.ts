import { addressKey } from '../../../../../shared/agent-session/agent-channels'
import { structuredAgentSessionDomainFingerprint } from '../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { persistedUIValuesEqual } from '../../../../../shared/collections/persisted-ui-equality'
import type { StoredNativeChatComposerDraft as Draft } from './native-chat-composer-draft-storage'

// All receipts for a broadcast descend from the same edit, even across several partial writes.
export function channelEditRevision(scopeKey: string, draft: Draft): string {
  return (
    draft.channelReceiptOf ??
    structuredAgentSessionDomainFingerprint({
      domain: 'channel-draft',
      sessionId: scopeKey,
      fields: {
        savedAt: draft.savedAt,
        text: draft.text,
        recipients: draft.channelRecipients,
        references: draft.channelReferences
      }
    })
  )
}

/** A delivery can finish during the typing debounce. Only a new edit may follow that receipt. */
export function canEditOverChannelReceipt(
  scopeKey: string,
  base: Draft | null,
  stored: Draft | null,
  next: Draft | null
): boolean {
  if (!base || !next || next.channelReceiptOf || (stored && !stored.channelReceiptOf)) {
    return false
  }
  if (stored && stored.channelReceiptOf !== channelEditRevision(scopeKey, base)) {
    return false
  }
  return (
    next.text !== base.text ||
    !persistedUIValuesEqual(next.channelRecipients, base.channelRecipients) ||
    !persistedUIValuesEqual(next.channelReferences, base.channelReferences)
  )
}

// Keep only positions into the exact confirmed recipient list, never a second copy of the prompt.
export type ChannelReceipt = { edit: string; remaining: number[] }

export function compactChannelReceipt(
  scopeKey: string,
  base: Draft,
  next: Draft
): ChannelReceipt | undefined {
  const edit = next.channelReceiptOf
  if (
    !edit ||
    !base.channelRecipients ||
    !next.channelRecipients ||
    edit !== channelEditRevision(scopeKey, base)
  ) {
    return
  }
  const unsent = new Set(next.channelRecipients.map(addressKey))
  const remaining = base.channelRecipients.flatMap((member, i) =>
    unsent.has(addressKey(member)) ? [i] : []
  )
  return remaining.length === unsent.size ? { edit, remaining } : undefined
}

export function restoreChannelReceipt(
  scopeKey: string,
  base: Draft | null | undefined,
  receipt: ChannelReceipt,
  savedAt: number
): Draft | undefined {
  const recipients = base?.channelRecipients
  if (!recipients || receipt.edit !== channelEditRevision(scopeKey, base)) {
    return
  }
  const remaining = new Set(receipt.remaining)
  const channelRecipients = recipients.filter((_, i) => remaining.has(i))
  if (!channelRecipients.length || channelRecipients.length !== receipt.remaining.length) {
    return
  }
  return { ...base, savedAt, channelRecipients, channelReceiptOf: receipt.edit }
}
