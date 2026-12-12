import { agentChoiceCliApply } from '../../../agent-launch/choices/agent-choice-cli-apply'
import type { AgentSessionOptionCatalog, CatalogOption } from './agent-session-option-catalog-types'

// Every model takes these; `none` only some, and elsewhere Freehand runs low in its place or refuses it.
export const FREEHAND_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

const FREEHAND_EFFORT_LABELS: Record<(typeof FREEHAND_EFFORT_LEVELS)[number], string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max'
}

export const FREEHAND_DEFAULT_EFFORT = 'high'

export const FREEHAND_EFFORT_CHOICES = FREEHAND_EFFORT_LEVELS.map((value) => ({
  value,
  label: FREEHAND_EFFORT_LABELS[value]
}))

const FREEHAND_EFFORT: CatalogOption = {
  id: 'effort',
  label: 'Reasoning effort',
  category: 'thought_level',
  kind: {
    type: 'select',
    choices: FREEHAND_EFFORT_CHOICES,
    defaultValue: FREEHAND_DEFAULT_EFFORT
  },
  apply: {
    ...agentChoiceCliApply(
      'freehand',
      [
        {
          kind: 'value',
          names: ['--effort'],
          lift: 'separate-and-long-equals',
          recognizes: (value) => FREEHAND_EFFORT_LEVELS.some((level) => level === value)
        }
      ],
      '--effort'
    )
  }
}

export const FREEHAND_SESSION_OPTION_CATALOG: AgentSessionOptionCatalog = {
  supportsWorkerLaunchPreferences: true,
  // Freehand routes across OpenAI, Anthropic, and custom gateways; admit caller-supplied model IDs.
  models: [],
  modelApply: {
    ...agentChoiceCliApply(
      'freehand',
      [
        {
          kind: 'value',
          names: ['--model'],
          lift: 'separate-and-long-equals'
        }
      ],
      '--model'
    )
  },
  unknownModelOptions: [FREEHAND_EFFORT]
}
