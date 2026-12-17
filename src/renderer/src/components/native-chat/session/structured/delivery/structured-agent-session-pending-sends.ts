import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { structuredSessionKey } from '../structured-session-key'
import type {
  structuredAgentSessionSendBody,
  StructuredAgentSessionTargetSelection
} from '../../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { AgentJournalCursor } from '../../../../../../../shared/agent-session/journal/agent-session-journal-identity'
// Keep unanswered sends in memory only for the sender and mounted views.

export type StructuredAgentSessionPendingSend = {
  clientMessageId: string
  sessionId: string
  target?: RuntimeClientTarget
  body: ReturnType<typeof structuredAgentSessionSendBody>
  previewUris: readonly string[]
  queuedAt: number
  delivery?: 'queue-if-active'
  selection?: Readonly<Record<string, string>>
  options?: Readonly<Record<string, string>>
  optionsAgent?: string
  targetSelection?: StructuredAgentSessionTargetSelection
  usageLimitContinuationOfTurnItemId?: string
  /** Only sending is live work; settled content stays until the host records it or the chat closes. */
  phase: 'sending' | 'recorded' | 'unconfirmed'
  /** Set when `phase === 'recorded'`: whether the host held it as a queued card or dispatched it directly. */
  recordedDisposition?: 'queued' | 'dispatched'
  /** Waiting on this send's staged attachment uploads before dispatching. */
  uploadState?: 'uploading' | 'failed'
  /** Why an upload failed, when more specific than the generic failure notice. */
  uploadFailureReason?: 'stalled'
  /** A read past this acknowledgement supersedes the echo even when its row is off-page. */
  recordedCursor?: AgentJournalCursor
  /** Captured placement only, never evidence that the host received this input. */
  afterSequence?: number
  /** Its request went out, so it may have reached the host. */
  issued: boolean
  /** A sender outside the chat keeps its own copy, so nothing goes to the chat's composer. */
  callerKeepsText?: true
  /** Recheck caller-owned authorization after all asynchronous preparation, before issue. */
  canIssue?: (clientMessageId: string) => boolean
  /** Made while the chat read Stopping: drawn after that turn until the host records it. */
  sentWhileStopping?: true
  /** Each image's SSH connection, in body order, so a returned image still opens remotely. */
  imageConnectionIds?: readonly (string | null)[]
  /** Read when the message comes back to the chat's composer: the reply custody its send took the
   *  reply under, or null if it took none. Its reply strip returns only while nothing has decided
   *  the chat's reply since; otherwise the words keep their quote. */
  replyCustody?: () => number | null
}

type SendAddress = { sessionId: string; target?: RuntimeClientTarget | null }
/** A bare session ID always addresses the local runtime. */
export type StructuredSendScope = string | SendAddress

export function sendScopeKey(scope: StructuredSendScope): string {
  const { sessionId, target = { kind: 'local' } } =
    typeof scope === 'string' ? { sessionId: scope } : scope
  return structuredSessionKey(sessionId, target)
}

type SessionSends = {
  scope: SendAddress
  entries: readonly StructuredAgentSessionPendingSend[]
  /** Why the last message went back to the composer; cleared by the next send. */
  notice: string | null
  /** Writes that keep every send out meanwhile: a /clear, whose host refuses them. */
  holds: number
  listeners: Set<() => void>
}

export const EMPTY_STRUCTURED_AGENT_SESSION_SENDS: readonly StructuredAgentSessionPendingSend[] = []
const sessions = new Map<string, SessionSends>()

function sessionSends(scope: StructuredSendScope): SessionSends {
  let state = sessions.get(sendScopeKey(scope))
  if (!state) {
    state = {
      scope:
        typeof scope === 'string'
          ? { sessionId: scope }
          : { sessionId: scope.sessionId, target: scope.target },
      entries: EMPTY_STRUCTURED_AGENT_SESSION_SENDS,
      notice: null,
      holds: 0,
      listeners: new Set()
    }
    sessions.set(sendScopeKey(scope), state)
  }
  return state
}

export function publishStructuredAgentSessionSends(
  scope: StructuredSendScope,
  change: Partial<Omit<SessionSends, 'listeners' | 'scope'>>
): void {
  const state = sessionSends(scope)
  Object.assign(state, change)
  for (const listener of state.listeners) {
    listener()
  }
}

export function updateStructuredAgentSessionPendingSend(
  scope: StructuredSendScope,
  clientMessageId: string,
  change: Partial<StructuredAgentSessionPendingSend> | null
): void {
  const state = sessionSends(scope)
  publishStructuredAgentSessionSends(scope, {
    entries: state.entries.flatMap((entry) =>
      entry.clientMessageId !== clientMessageId ? [entry] : change ? [{ ...entry, ...change }] : []
    )
  })
}

export function findStructuredAgentSessionPendingSend(
  scope: StructuredSendScope,
  clientMessageId: string
): StructuredAgentSessionPendingSend | undefined {
  return sessions
    .get(sendScopeKey(scope))
    ?.entries.find((entry) => entry.clientMessageId === clientMessageId)
}

export function getStructuredAgentSessionPendingSends(
  sessionId: string,
  target?: RuntimeClientTarget | null
): readonly StructuredAgentSessionPendingSend[] {
  return (
    sessions.get(sendScopeKey({ sessionId, target }))?.entries ??
    EMPTY_STRUCTURED_AGENT_SESSION_SENDS
  )
}

export function structuredAgentSessionSendsWatched(scope: StructuredSendScope): boolean {
  return (sessions.get(sendScopeKey(scope))?.listeners.size ?? 0) > 0
}

export function structuredAgentSessionSendOut(scope: StructuredSendScope): boolean {
  return (
    structuredAgentSessionSendsHeld(scope) ||
    (sessions.get(sendScopeKey(scope))?.entries ?? []).some(
      (entry) => entry.phase === 'sending' && entry.uploadState === undefined
    )
  )
}

export function structuredAgentSessionSendsHeld(scope: StructuredSendScope): boolean {
  return (sessions.get(sendScopeKey(scope))?.holds ?? 0) > 0
}

/** Block sends until the idempotent release runs. */
export function holdStructuredAgentSessionSends(scope: StructuredSendScope): () => void {
  publishStructuredAgentSessionSends(scope, { holds: sessionSends(scope).holds + 1 })
  let held = true
  return () => {
    if (held) {
      held = false
      publishStructuredAgentSessionSends(scope, {
        holds: Math.max(0, sessionSends(scope).holds - 1)
      })
    }
  }
}

export function getStructuredAgentSessionSendNotice(scope: StructuredSendScope): string | null {
  return sessions.get(sendScopeKey(scope))?.notice ?? null
}

export function setStructuredAgentSessionSendNotice(
  scope: StructuredSendScope,
  notice: string
): void {
  publishStructuredAgentSessionSends(scope, { notice })
}

export function subscribeToStructuredAgentSessionPendingSends(
  scope: StructuredSendScope,
  listener: () => void
): () => void {
  const state = sessionSends(scope)
  state.listeners.add(listener)
  return () => {
    state.listeners.delete(listener)
  }
}

/** Forgets a chat's sends, keeping its listeners. */
export function clearStructuredAgentSessionPendingSends(scope: StructuredSendScope): void {
  const state = sessions.get(sendScopeKey(scope))
  if (state) {
    publishStructuredAgentSessionSends(scope, {
      entries: EMPTY_STRUCTURED_AGENT_SESSION_SENDS,
      notice: null
    })
    if (state.listeners.size === 0 && state.holds === 0) {
      sessions.delete(sendScopeKey(scope))
    }
  }
}

/** A closed chat's recorded echoes: the host has them, and no view is left to draw them. Live and unconfirmed sends stay. */
export function releaseRecordedStructuredAgentSessionSends(scope: StructuredSendScope): void {
  const state = sessions.get(sendScopeKey(scope))
  if (!state?.entries.some((entry) => entry.phase === 'recorded')) {
    return
  }
  const entries = state.entries.filter((entry) => entry.phase !== 'recorded')
  publishStructuredAgentSessionSends(scope, {
    entries: entries.length === 0 ? EMPTY_STRUCTURED_AGENT_SESSION_SENDS : entries
  })
  if (entries.length === 0 && state.listeners.size === 0 && state.holds === 0) {
    sessions.delete(sendScopeKey(scope))
  }
}

export function structuredAgentSessionsWithPendingSends() {
  return Array.from(sessions.values(), (state) => state.scope)
}
