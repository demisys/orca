import {
  IN_PROCESS_OPTIONS_READER,
  type StructuredAgentSessionOptionsReader
} from './structured-agent-session-resting-options'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { tuiAgentDisplayName } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureSentence } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentSessionOptionResult } from '../../../../shared/agent-session/agent-session-wire'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { agentChatPermissionModes } from '../../../../shared/agent-launch/permissions/agent-chat-permission-support'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'
import type { StructuredAgentRegistry } from '../providers/structured-agent-registry'
import type {
  AgentSessionTurnContext,
  TurnOutcome
} from '../operations/structured-agent-session-turns'
import { isAgentSessionInteractionMode } from '../../../../shared/agent-session/options/permissions/agent-session-interaction-mode'
import {
  type savedAgentSessionCatalogModels,
  structuredAgentSessionPickReply
} from './structured-agent-session-pick-reply'
import type { StructuredAgentSessionAdapter } from '../providers/structured-agent-session-adapter'
import { queuedPickApprovalRefusal } from '../operations/structured-agent-session-provider-handoff'
import { CLAUDE_CODE_MODE_OPTION_ID } from '../../../../shared/agent-session/options/catalog-providers/claude-code-mode-option'
import { keepsSessionStartModel } from '../../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'

/** Whether a chat's record holds a launch-only Code Mode that its agent honors. */
export function launchedInCodeMode(
  definition: ReturnType<StructuredAgentRegistry['definition']>,
  stored: Readonly<Record<string, string>>
): boolean {
  return (
    stored[CLAUDE_CODE_MODE_OPTION_ID] === 'true' &&
    definition?.restingOptions.acceptsLaunchOnlyKey?.(CLAUDE_CODE_MODE_OPTION_ID) === true
  )
}

/** Whether a chat's agent session exists, or is starting, and keeps the model it was
 *  created with. A start in flight counts: its launch line is built before the session is known. */
export function modelSetAtSessionStart(
  record: Pick<AgentSessionRecord, 'provider' | 'providerHandleChain'>,
  claimStatus: AgentSessionRecord['lease']['claimStatus']
): boolean {
  return (
    keepsSessionStartModel(record.provider) &&
    (record.providerHandleChain.length > 0 || claimStatus !== 'released')
  )
}

function acceptsOptionPick(
  agents: Pick<StructuredAgentRegistry, 'definition'>,
  provider: string,
  key: string,
  value: string,
  atLaunch = false
): boolean {
  const definition = agents.definition(provider)
  if (key === AGENT_CHAT_PERMISSION_MODE_OPTION_ID) {
    return (
      definition !== null &&
      agentChatPermissionModes(provider) !== null &&
      (value === 'own' ||
        agentChatPermissionModes(provider)?.modes.some((mode) => mode === value) === true)
    )
  }
  if (atLaunch && definition?.restingOptions.acceptsLaunchOnlyKey?.(key) === true) {
    return value === 'true' || value === 'false'
  }
  return (
    definition?.restingOptions.acceptsKey(key) === true &&
    (key !== 'interactionMode' || isAgentSessionInteractionMode(value))
  )
}

export function structuredAgentSessionOptionOverridesRefusal(
  agents: Pick<StructuredAgentRegistry, 'definition'>,
  provider: string,
  options: Readonly<Record<string, string>>,
  /** A chat's create, the only pick that may set launch-only keys. */
  { atLaunch = false }: { atLaunch?: boolean } = {}
) {
  const key = Object.keys(options).find(
    (key) => !acceptsOptionPick(agents, provider, key, options[key] ?? '', atLaunch)
  )
  return key === undefined
    ? null
    : refuse(
        'agent_session_operation_invalid',
        { reason: 'optionRejected' },
        `${provider} has no session option named ${key}`
      )
}

/** A chat create's picks, which alone may set launch-only keys. */
export function structuredAgentSessionLaunchOptionsRefusal(
  agents: Pick<StructuredAgentRegistry, 'definition'>,
  provider: string,
  options: Readonly<Record<string, string>>
) {
  return structuredAgentSessionOptionOverridesRefusal(agents, provider, options, { atLaunch: true })
}

async function offersSessionEffort(
  adapter: Pick<StructuredAgentSessionAdapter, 'readOptions'> | undefined,
  sessionId: string,
  fence: number,
  value: string
): Promise<boolean> {
  try {
    const live = await adapter?.readOptions?.({ sessionId, fence })
    return live?.sessionEfforts?.some((choice) => choice.value === value) === true
  } catch {
    // The lease can outlive the child that advertised the selector.
    return false
  }
}

/** Records literal picks for registered keys; the native control owns value acceptance. */
export async function recordStructuredAgentSessionOptionIntent(
  deps: {
    store: Pick<AgentSessionRecordStore, 'getRecord' | 'replaceSessionOptions' | 'updateRecord'>
    agents: Pick<StructuredAgentRegistry, 'definition'>
    adapter?: Pick<
      StructuredAgentSessionAdapter,
      'projectOptions' | 'permissionModePickRefused' | 'readOptions'
    >
  } & Parameters<typeof savedAgentSessionCatalogModels>[0],
  ctx: Pick<AgentSessionTurnContext, 'sessionId' | 'fence' | 'publish' | 'now'>,
  input: {
    envelope?: { expectedRuntimeFence?: number | null }
    key: string
    value: string
  },
  reader: StructuredAgentSessionOptionsReader = IN_PROCESS_OPTIONS_READER
): Promise<TurnOutcome<AgentSessionOptionResult>> {
  const { sessionId, fence } = ctx
  const record = deps.store.getRecord(sessionId)
  if (
    record?.providerSwitchedAtFence !== undefined &&
    input.envelope?.expectedRuntimeFence !== undefined &&
    input.envelope.expectedRuntimeFence !== null &&
    input.envelope.expectedRuntimeFence < record.providerSwitchedAtFence
  ) {
    return {
      ok: false,
      refusal: refuse(
        'agent_session_checkpoint_stale',
        { reason: 'fenceStale', currentFence: record.lease.runtimeFence },
        'The chat switched agents; pick an option for the current agent.'
      )
    }
  }
  if (!record || !acceptsOptionPick(deps.agents, record.provider, input.key, input.value)) {
    return {
      ok: false,
      refusal: refuse(
        'agent_session_operation_invalid',
        { reason: 'optionRejected' },
        `${record?.provider ?? 'This session'} has no session option named ${input.key}`
      )
    }
  }
  if (!reader.readsWithoutModel && input.key === 'model' && input.value === '') {
    return { ok: true, value: { key: input.key, value: input.value, options: {} } }
  }
  const changesLockedOption =
    (input.key === 'model' || input.key === 'effort') &&
    modelSetAtSessionStart(record, record.lease.claimStatus) &&
    record.options?.[input.key] !== input.value
  const effortOfferedLive =
    changesLockedOption &&
    input.key === 'effort' &&
    record.lease.claimStatus === 'live' &&
    (await offersSessionEffort(deps.adapter, sessionId, fence, input.value))
  if (changesLockedOption && !effortOfferedLive) {
    const agentName = tuiAgentDisplayName(record.provider) ?? record.provider
    return {
      ok: false,
      refusal: refuse(
        'agent_session_operation_invalid',
        { reason: 'optionRejected' },
        `${agentName} cannot use that ${input.key} in this chat. Start a new chat to use another.`
      )
    }
  }
  let options: Readonly<Record<string, string>>
  if (input.key === AGENT_CHAT_PERMISSION_MODE_OPTION_ID) {
    if (
      input.value === 'auto' &&
      deps.adapter?.permissionModePickRefused?.(sessionId, 'auto') === true
    ) {
      const agentName = tuiAgentDisplayName(record.provider) ?? record.provider
      return {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          {
            reason: 'autoPermissionUnavailable',
            ...(isTuiAgent(record.provider) ? { agent: record.provider } : {})
          },
          agentSessionFailureSentence(
            agentSessionFailureFact('autoPermissionUnavailable'),
            'rejection',
            { agentName }
          )
        )
      }
    }
    const permissionMode = input.value
    await deps.store.replaceSessionOptions({ sessionId, fence, permissionMode, now: ctx.now() })
    if (
      record.stagedTargetSelection &&
      queuedPickApprovalRefusal(record.stagedTargetSelection.agent, {
        provider: record.provider,
        permissionMode
      })
    ) {
      await deps.store.updateRecord(sessionId, {
        kind: 'staged-target-selection',
        targetSelection: null,
        onlyIfAgent: record.stagedTargetSelection.agent,
        now: ctx.now()
      })
    }
    // Preserve the wire’s permission mode within options.
    options = { ...record.options, [input.key]: input.value }
  } else {
    const picked = { sessionId, fence, ...input, models: undefined, now: ctx.now() }
    options =
      (await deps.store.updateRecord(picked.sessionId, { kind: 'pick-option', args: picked }))
        .options ?? {}
  }
  ctx.publish()
  return {
    ok: true,
    value: {
      ...input,
      options:
        deps.adapter?.projectOptions?.(sessionId, options)?.options ??
        structuredAgentSessionPickReply(options, undefined)
    }
  }
}
