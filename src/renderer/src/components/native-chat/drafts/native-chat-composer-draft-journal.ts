// Journal unconfirmed drafts synchronously on unload; journal returned additions immediately because crashes skip unload and their source is deleted.

import {
  compactChannelReceipt,
  restoreChannelReceipt,
  type ChannelReceipt
} from './native-chat-channel-revision'
import { isChannelDraftScope } from './native-chat-draft-scope'
import {
  confirmedChannelDrafts,
  type UnconfirmedDraftChange
} from './native-chat-composer-draft-memory'
import {
  withNativeChatComposerDraftAddition,
  type NativeChatComposerDraftAddition
} from './native-chat-composer-draft-addition'
import {
  parseStoredNativeChatComposerDraft,
  type StoredNativeChatComposerDraft
} from './native-chat-composer-draft-storage'

const JOURNAL_KEY = 'orca:nativeChatComposerDraftJournal:v1'
// Cap draft bodies and additions separately. Small receipts and removals prevent delivered drafts returning.
export const MAX_JOURNAL_CHARS = 256_000
export const MAX_JOURNAL_ADDITIONS_CHARS = 800_000

// Replay only earlier runs’ entries; this run already holds its own changes in memory.
const THIS_RUN = `${Date.now()}-${Math.random()}`

type EntryBase = { readonly scopeKey: string; readonly at: number; readonly run?: string }
type DraftEntry = EntryBase & UnconfirmedDraftChange & { readonly channelBaseAt?: number | null }
type AdditionEntry = EntryBase & { readonly addition: NativeChatComposerDraftAddition }
type ReceiptEntry = EntryBase & { readonly channelBaseAt: number; readonly receipt: ChannelReceipt }
type JournalEntry = DraftEntry | AdditionEntry | ReceiptEntry

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAddition(entry: JournalEntry): entry is AdditionEntry {
  return 'addition' in entry
}

function parseEntry(entry: unknown): JournalEntry[] {
  if (!isRecord(entry)) {
    return []
  }
  const { scopeKey, draft, at, addition } = entry
  if (typeof scopeKey !== 'string' || typeof at !== 'number') {
    return []
  }
  const run = typeof entry.run === 'string' ? entry.run : undefined
  if ('receipt' in entry) {
    const { receipt, channelBaseAt } = entry
    if (
      !isChannelDraftScope(scopeKey) ||
      typeof channelBaseAt !== 'number' ||
      !isRecord(receipt) ||
      typeof receipt.edit !== 'string' ||
      !Array.isArray(receipt.remaining) ||
      !receipt.remaining.every(Number.isSafeInteger)
    ) {
      return []
    }
    return [
      {
        scopeKey,
        at,
        run,
        channelBaseAt,
        receipt: { edit: receipt.edit, remaining: receipt.remaining }
      }
    ]
  }
  if (!isRecord(addition)) {
    const channelBaseAt =
      typeof entry.channelBaseAt === 'number' || entry.channelBaseAt === null
        ? entry.channelBaseAt
        : undefined
    return [{ scopeKey, draft: parseStoredNativeChatComposerDraft(draft), at, run, channelBaseAt }]
  }
  const parsed = parseStoredNativeChatComposerDraft({
    text: typeof addition.text === 'string' ? addition.text : '',
    document: addition.document,
    pastedTextFiles: addition.pastedTextFiles,
    images: Array.isArray(addition.images) ? addition.images : [],
    savedAt: at
  })
  return parsed
    ? [
        {
          scopeKey,
          at,
          run,
          addition: {
            text: parsed.text,
            images: parsed.images,
            document: parsed.document,
            pastedTextFiles: parsed.pastedTextFiles,
            ...(addition.fromUser === true ? { fromUser: true } : {}),
            ...(typeof addition.before === 'string' ? { before: addition.before } : {}),
            ...(Array.isArray(addition.fills)
              ? { fills: addition.fills.filter((id) => typeof id === 'string') }
              : {})
          }
        }
      ]
    : []
}

function readEntries(): JournalEntry[] {
  try {
    const raw = localStorage.getItem(JOURNAL_KEY)
    const entries: unknown = raw === null ? [] : JSON.parse(raw)
    return Array.isArray(entries) ? entries.flatMap(parseEntry) : []
  } catch {
    return []
  }
}

function writeEntries(entries: readonly JournalEntry[]): boolean {
  try {
    if (entries.length === 0) {
      localStorage.removeItem(JOURNAL_KEY)
    } else {
      localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries))
    }
    return true
  } catch {
    // A full localStorage loses only what storage itself had not yet confirmed.
    return false
  }
}

export type NativeChatComposerDraftJournalSnapshot = readonly JournalEntry[]

/** Snapshot before reading storage so later live-window writes cannot be overwritten by replay. */
export function snapshotNativeChatComposerDraftJournal(): NativeChatComposerDraftJournalSnapshot {
  return readEntries().filter((entry) => entry.run !== THIS_RUN)
}

/** Replay newer drafts and additions once, return changed drafts for persistence, and discard entries older than storage. */
export function replayNativeChatComposerDraftJournal(
  drafts: Map<string, StoredNativeChatComposerDraft | null>,
  entries: NativeChatComposerDraftJournalSnapshot
): Set<string> {
  const changed = new Set<string>()
  const removedAt = new Map<string, number>()
  for (const entry of entries) {
    if (isAddition(entry)) {
      continue
    }
    const stored = drafts.get(entry.scopeKey)
    // Channel writes compare an exact base; clocks in different windows need not be ordered.
    const stale =
      entry.channelBaseAt !== undefined
        ? entry.channelBaseAt !== (stored?.savedAt ?? null)
        : stored && stored.savedAt >= entry.at
    if (stale) {
      pruneNativeChatComposerDraftJournal(entry.scopeKey, entry.at)
      continue
    }
    const draft =
      'receipt' in entry
        ? restoreChannelReceipt(entry.scopeKey, stored, entry.receipt, entry.at)
        : entry.draft
    if (draft === undefined) {
      pruneNativeChatComposerDraftJournal(entry.scopeKey, entry.at)
      continue
    }
    drafts.set(entry.scopeKey, draft)
    if (!draft) {
      removedAt.set(entry.scopeKey, entry.at)
    }
    changed.add(entry.scopeKey)
  }
  const additions = entries.filter(isAddition).sort((left, right) => left.at - right.at)
  for (const { scopeKey, at, addition } of additions) {
    const base = drafts.get(scopeKey) ?? null
    if ((base?.savedAt ?? removedAt.get(scopeKey) ?? 0) >= at) {
      pruneNativeChatComposerDraftJournal(scopeKey, at)
      continue
    }
    const from = base ?? { text: '', images: [], savedAt: 0 }
    const next = withNativeChatComposerDraftAddition(from, addition)
    drafts.set(scopeKey, {
      ...from,
      ...next,
      savedAt: at
    })
    changed.add(scopeKey)
  }
  return changed
}

/** Preserve other windows’ entries and journal unconfirmed changes within the whole-draft cap; omitted writes still go to storage. */
export function journalNativeChatComposerDraftChanges(
  changes: ReadonlyMap<string, UnconfirmedDraftChange>
): void {
  if (changes.size === 0) {
    return
  }
  const kept = readEntries().filter((entry) => isAddition(entry) || !changes.has(entry.scopeKey))
  let used = JSON.stringify(kept.filter((entry) => 'draft' in entry && entry.draft)).length
  const added: JournalEntry[] = []
  const bySize = [...changes]
    .map(([scopeKey, change]): DraftEntry | ReceiptEntry => {
      const entry = { scopeKey, at: change.at, run: THIS_RUN }
      if (!isChannelDraftScope(scopeKey)) {
        return { ...entry, draft: change.draft }
      }
      // An earlier recipient may have committed while this receipt waited for its turn.
      const base = confirmedChannelDrafts.get(scopeKey)
      if (base && change.draft) {
        const receipt = compactChannelReceipt(scopeKey, base, change.draft)
        if (receipt) {
          return { ...entry, channelBaseAt: base.savedAt, receipt }
        }
      }
      return { ...entry, draft: change.draft, channelBaseAt: base?.savedAt ?? null }
    })
    .map((entry) => ({ entry, size: JSON.stringify(entry).length + 1 }))
    .sort((left, right) => left.size - right.size)
  for (const { entry, size } of bySize) {
    if ('receipt' in entry || !entry.draft) {
      added.push(entry)
      continue
    }
    if (used + size > MAX_JOURNAL_CHARS) {
      continue
    }
    added.push(entry)
    used += size
  }
  if (added.length > 0) {
    writeEntries([...kept, ...added])
  }
}

/** Journal additions immediately; false means they need storage confirmation before their source can be deleted. */
export function journalNativeChatComposerDraftAddition(
  scopeKey: string,
  addition: NativeChatComposerDraftAddition,
  at: number
): boolean {
  const entries: JournalEntry[] = [...readEntries(), { scopeKey, at, run: THIS_RUN, addition }]
  const additions = JSON.stringify(entries.filter(isAddition)).length
  return additions <= MAX_JOURNAL_ADDITIONS_CHARS && writeEntries(entries)
}

/** Any window’s newer confirmed write prunes older entries so replay cannot resurrect sent or replaced drafts. */
export function pruneNativeChatComposerDraftJournal(scopeKey: string, confirmedAt: number): void {
  try {
    if (localStorage.getItem(JOURNAL_KEY) === null) {
      return
    }
  } catch {
    return
  }
  const entries = readEntries()
  const kept = entries.filter((entry) => entry.scopeKey !== scopeKey || entry.at > confirmedAt)
  if (kept.length !== entries.length) {
    writeEntries(kept)
  }
}
