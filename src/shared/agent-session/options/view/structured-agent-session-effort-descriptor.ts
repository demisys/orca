import type { SessionOptionDescriptor } from '../../../native-chat/input/native-chat-session-options'
import type { StructuredAgentSessionOptionState } from '../structured-agent-session-options'

/** A launch-only model may have a live effort selector even when the agent lists no models. */
export function applySessionStartLocks(
  state: StructuredAgentSessionOptionState,
  snapshot: SessionOptionDescriptor[]
): SessionOptionDescriptor[] {
  if (!state.modelSetAtStart) {
    return snapshot
  }
  const choices = state.sessionEfforts
  const effort = state.record.values.effort
  const liveEffort: SessionOptionDescriptor | undefined = choices?.length
    ? {
        id: 'effort',
        label: 'Reasoning effort',
        category: 'thought_level',
        kind: {
          type: 'select',
          choices,
          currentValue: typeof effort?.value === 'string' ? effort.value : undefined
        },
        valueSource: effort?.source ?? 'unknown',
        transport: 'agent-session',
        settable: true
      }
    : undefined
  const rows = snapshot.map<SessionOptionDescriptor>((option) => {
    if (option.id === 'effort' && liveEffort) {
      return { ...liveEffort, label: option.label, category: option.category }
    }
    if ((option.id === 'model' || option.id === 'effort') && !option.disabledReason) {
      return { ...option, settable: false, disabledReason: 'set-when-session-starts' }
    }
    return option
  })
  if (liveEffort && !rows.some((row) => row.id === 'effort')) {
    rows.push(liveEffort)
  }
  return rows
}
