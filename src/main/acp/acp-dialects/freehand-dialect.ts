import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { AcpDialect } from './acp-dialect'

// Earlier servers acknowledged queueing, even if a refusal later discarded the message.
const steeringReceipts = lazyZodSchema(() =>
  z.looseObject({
    steering: z.looseObject({ supported: z.literal(true), acknowledgesDelivery: z.literal(true) })
  })
)

const compaction = lazyZodSchema(() =>
  z.looseObject({ compaction: z.looseObject({ supported: z.literal(true) }) })
)

// oxlint-disable-next-line no-control-regex -- Match Python's whitespace, including U+001C through U+001F.
const compactAtStart = /^\/compact(?=$|[\p{White_Space}\u001c-\u001f])/u

export const FREEHAND_ACP_DIALECT: AcpDialect = {
  sessionSteering: ({ _meta }) => steeringReceipts.safeParse(_meta).success,
  steeringWaitsForDelivery: true,
  sessionCompaction: ({ _meta }) => compaction.safeParse(_meta).success,
  // Freehand recognizes /compact before stripping leading spaces from ordinary messages.
  escapePromptStart: (text) => text.replace(compactAtStart, ' /compact'),
  compactionReplyTokens: (reply) => {
    const tokens = /Context compacted: ([\d,]+) \u2192 ~([\d,]+) tokens;/.exec(reply)
    return tokens
      ? {
          tokensBefore: Number(tokens[1]!.replaceAll(',', '')),
          tokensAfter: Number(tokens[2]!.replaceAll(',', ''))
        }
      : undefined
  },
  // A bash call's title is the model's description of the command, not the tool.
  toolName: (update) => (update.kind === 'execute' ? 'bash' : undefined)
}
