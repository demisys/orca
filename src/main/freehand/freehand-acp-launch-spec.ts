import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { FREEHAND_ACP_DIALECT } from '../acp/acp-dialects/freehand-dialect'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import { readFreehandContextUsage } from './freehand-context-usage'
import { readFreehandOwnMcpServerNames } from './freehand-own-mcp-server-names'
import { getFreehandHomeDir } from './workspace-trust'
import type { AgentSessionModelOption } from '../../shared/agent-session/options/model-catalog/agent-session-model-option'
import {
  FREEHAND_DEFAULT_EFFORT,
  FREEHAND_EFFORT_CHOICES
} from '../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-freehand'
import { parseFreehandModels } from '../../shared/source-control/ai/generation/commit-message-agent-spec-freehand'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import type { StructuredAgentSessionHistory } from '../native-chat/conversation-adoption/structured-agent-cli-conversations'

// Session History lists Freehand's sessions as terminal ones; no row maps to a chat.
const FREEHAND_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: () => null
}

/** `freehand models` rows; the listing carries no efforts, so each row offers those every model takes. */
function parseFreehandModelListing(stdout: string): AgentSessionModelOption[] {
  return parseFreehandModels(stdout).map(({ id, label }) => ({
    id,
    label,
    isDefault: false,
    defaultEffort: FREEHAND_DEFAULT_EFFORT,
    efforts: FREEHAND_EFFORT_CHOICES.map((choice) => ({ ...choice }))
  }))
}

export const FREEHAND_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'freehand',
  command: 'freehand',
  // Its ACP server asks no approvals: every command runs as the user.
  args: ({ model, effort }) => [
    ...(model ? ['--model', model] : []),
    // An effort outside its list would stop it at the argument check.
    ...(FREEHAND_EFFORT_CHOICES.some((choice) => choice.value === effort) && effort
      ? ['--effort', effort]
      : []),
    'acp'
  ],
  // A load keeps its own settings; pass both for a replacement session and older ACP servers.
  launchesWithModel: 'always',
  env: {},
  dialect: FREEHAND_ACP_DIALECT,
  compaction: true,
  compactionInstructions: true,
  readContextUsage: readFreehandContextUsage,
  loginCommand: agentSessionSetupFor('freehand')?.loginCommand ?? [],
  // The whole home: sign-in, settings and sessions.
  account: directoryAccountBinding('FREEHAND_HOME', (homePath) => join(homePath, '.freehand')),
  // Where `uv tool install` links it.
  installDirectories: ({ homePath }) => [join(homePath, '.local', 'bin')],
  // 0.1.5 is the release checked to serve ACP.
  minimumVersions: ['0.1.5'],
  modelDiscovery: {
    kind: 'command',
    args: ['models'],
    parse: parseFreehandModelListing,
    listingNamesConfiguredModel: false
  },
  // Signing in rewrites auth.json; config.json names the provider whose models are listed.
  modelConfigFiles: ({ env, homePath }) =>
    ['auth.json', 'config.json'].map((name) => join(getFreehandHomeDir(env, homePath), name)),
  // It refuses a session whose server is named like one of its own.
  ownMcpServerNames: readFreehandOwnMcpServerNames,
  // No `instructions`: its ACP server has no channel for them, so a chat with any cannot start.
  transcriptImport: null,
  sessionHistory: FREEHAND_SESSION_HISTORY,
  // No session/delete: a naming task's session would land in the user's Freehand history.
  keepsEverySession: true,
  // A new session reads the folder's AGENTS.md and skills only when the folder is already trusted.
  workspaceTrust: 'freehand'
}
