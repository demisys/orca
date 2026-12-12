import type { AcpDialect } from './acp-dialect'

export const FREEHAND_ACP_DIALECT: AcpDialect = {
  // A bash call's title is the model's description of the command, not the tool.
  toolName: (update) => (update.kind === 'execute' ? 'bash' : undefined)
}
