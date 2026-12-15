import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { AcpDialect } from './acp-dialect'

// Earlier servers acknowledged queueing, even if a refusal later discarded the message.
const steeringReceipts = lazyZodSchema(() =>
  z.looseObject({
    steering: z.looseObject({ supported: z.literal(true), acknowledgesDelivery: z.literal(true) })
  })
)

export const FREEHAND_ACP_DIALECT: AcpDialect = {
  sessionSteering: ({ _meta }) => steeringReceipts.safeParse(_meta).success,
  steeringWaitsForDelivery: true,
  // A bash call's title is the model's description of the command, not the tool.
  toolName: (update) => (update.kind === 'execute' ? 'bash' : undefined)
}
