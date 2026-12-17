import type { ChannelMember } from '../../../../../shared/agent-session/agent-channels'
import { persistedUIValuesEqual } from '../../../../../shared/collections/persisted-ui-equality'
import { snapshotNativeChatComposerDraftJournal } from './native-chat-composer-draft-journal'
import { isChannelDraftScope } from './native-chat-draft-scope'
import {
  confirmedChannelDrafts,
  dirtyScopes,
  hasLocalChange,
  installNativeChatDraftRecord,
  notifyScope,
  records,
  refusedScopes,
  unconfirmed,
  type UnconfirmedDraftChange
} from './native-chat-composer-draft-memory'
import {
  nativeChatComposerDraftStorage,
  parseStoredNativeChatComposerDraft,
  type StoredNativeChatComposerDraft
} from './native-chat-composer-draft-storage'

type ChannelInput = { text: string; recipients: ChannelMember[]; references?: ChannelMember[] }

export function matchesChannelInput(scopeKey: string, input: ChannelInput): boolean {
  const current = records.get(scopeKey)
  return (
    !!current &&
    current.text === input.text &&
    current.channelRecipients === input.recipients &&
    current.channelReferences === input.references
  )
}

export function rememberChannelDraftBase(
  scopeKey: string,
  draft: StoredNativeChatComposerDraft | null
): void {
  if (!isChannelDraftScope(scopeKey)) {
    return
  }
  if (draft) {
    confirmedChannelDrafts.set(scopeKey, draft)
  } else {
    confirmedChannelDrafts.delete(scopeKey)
  }
}

function adoptChannelDraft(scopeKey: string, draft: StoredNativeChatComposerDraft | null): void {
  rememberChannelDraftBase(scopeKey, draft)
  refusedScopes.delete(scopeKey)
  installNativeChatDraftRecord(scopeKey, draft ?? undefined)
  notifyScope(scopeKey)
}

export async function persistChannelDraft(
  scopeKey: string,
  change: UnconfirmedDraftChange,
  preceding: ReadonlySet<Promise<boolean>> | undefined
): Promise<boolean> {
  if (preceding) {
    await Promise.all(preceding)
  }
  const base = confirmedChannelDrafts.get(scopeKey) ?? null
  let conflict: StoredNativeChatComposerDraft | null | undefined
  await nativeChatComposerDraftStorage().update(scopeKey, (stored) => {
    const before = parseStoredNativeChatComposerDraft(stored)
    if (!persistedUIValuesEqual(before, base)) {
      conflict = before
      return undefined
    }
    return change.draft
  })
  if (conflict !== undefined) {
    if (unconfirmed.get(scopeKey) === change) {
      unconfirmed.delete(scopeKey)
      if (!dirtyScopes.has(scopeKey)) {
        adoptChannelDraft(scopeKey, conflict)
      }
    }
    return false
  }
  rememberChannelDraftBase(scopeKey, change.draft)
  return true
}

/** Even a clean restored draft can have been sent elsewhere before its notification arrives. */
export async function isChannelDraftCheckpointed(
  scopeKey: string,
  sent: ChannelInput
): Promise<boolean> {
  const draft = records.get(scopeKey)
  if (!draft || !matchesChannelInput(scopeKey, sent)) {
    return false
  }
  const journal = snapshotNativeChatComposerDraftJournal()
  const stored = parseStoredNativeChatComposerDraft(
    await nativeChatComposerDraftStorage().read(scopeKey)
  )
  if (hasLocalChange(scopeKey) || records.get(scopeKey) !== draft) {
    return false
  }
  if (!stored || !persistedUIValuesEqual(stored, draft)) {
    adoptChannelDraft(scopeKey, stored)
    return false
  }
  // A peer can have delivered this exact draft but failed to save its receipt in IndexedDB.
  const pending = journal.find(
    (entry) =>
      entry.scopeKey === scopeKey && 'draft' in entry && entry.channelBaseAt === stored.savedAt
  )
  if (pending && 'draft' in pending) {
    dirtyScopes.add(scopeKey)
    installNativeChatDraftRecord(scopeKey, pending.draft ?? undefined)
    notifyScope(scopeKey)
    return false
  }
  return true
}
