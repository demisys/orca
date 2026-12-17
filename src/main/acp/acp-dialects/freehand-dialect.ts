import { z } from 'zod'
import { isRuntimePathAbsolute } from '../../../shared/file-access/cross-platform-path'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { freehandPromptCache } from '../../freehand/freehand-prompt-cache'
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

const usageMeta = lazyZodSchema(() =>
  z.object({
    kind: z.enum(['model_call', 'compaction', 'transcript_edit']),
    turn: z.int().nonnegative(),
    model: z.string().min(1),
    capturedAt: z.int().positive(),
    requestedAt: z.int().positive().optional(),
    tokensBefore: z.int().nonnegative().optional(),
    cachedTokens: z.int().nonnegative().optional(),
    cacheWriteTokens: z.int().nonnegative().optional()
  })
)

const commandOriginSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('builtin') }),
    z.object({ kind: z.literal('file') }),
    z.object({
      kind: z.literal('skill'),
      scope: z.enum(['personal', 'project']),
      path: z
        .string()
        .refine((path) => isRuntimePathAbsolute(path) && !path.includes('\0'))
        .optional()
    })
  ])
)

// oxlint-disable-next-line no-control-regex -- Match Python's whitespace, including U+001C through U+001F.
const compactAtStart = /^\/compact(?=$|[\p{White_Space}\u001c-\u001f])/u

export const FREEHAND_ACP_DIALECT: AcpDialect = {
  usageMetadata: (update) => {
    const meta = usageMeta.safeParse(update._meta?.['freehand/usage']).data
    if (!meta) {
      return undefined
    }
    const promptCache = freehandPromptCache({ ...meta, edited: meta.kind !== 'model_call' })
    const change =
      meta.kind === 'transcript_edit'
        ? 'trim'
        : meta.kind === 'compaction'
          ? 'compaction'
          : undefined
    return {
      capturedAt: meta.capturedAt,
      provider: {
        readings: [
          { turn: meta.turn, usedTokens: update.used, change, tokensBefore: meta.tokensBefore }
        ],
        promptCache
      }
    }
  },
  commandOrigin: ({ _meta }) => {
    const origin = _meta?.['freehand/command']
    if (origin === undefined) {
      return undefined
    }
    const result = commandOriginSchema.safeParse(origin)
    if (!result.success || result.data.kind === 'file') {
      return undefined
    }
    if (result.data.kind === 'builtin') {
      return { builtin: true }
    }
    const { scope, path } = result.data
    return {
      skillSource: {
        sourceKind: scope === 'personal' ? 'home' : 'repo',
        ...(path ? { skillFilePath: path } : {})
      }
    }
  },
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
