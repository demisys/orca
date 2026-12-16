import { ArrowUpRight } from 'lucide-react'
import { useContext, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openOrchestrationWorker } from '@/lib/open-orchestration-worker'
import { installWindowVisibilityTimeoutPoller } from '@/lib/window-activity/window-visibility-timeout-poller'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  sessionWorkerIsRunning,
  type OrchestrationSessionWorker
} from '../../../../../../shared/orchestration-session-workers'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { OrchestrationWorkerReadTranscriptResult } from '../../../../../../shared/orchestration/workers/orchestration-worker-output'
import { nativeChatMessageCopyText } from '../../../../../../shared/native-chat/transcript/messages/native-chat-message-copy-text'
import { nativeChatToolLineLabel } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-label'
import { NativeChatToolRunWindowContext } from '../../tools/runs/native-chat-tool-run-window-context'
import { nativeChatToolRowVerb } from '../../tools/lines/native-chat-tool-line-label'
import { NativeChatMarkdown } from '../../markdown/NativeChatMarkdown'
import { NativeChatCodeBlock } from '../../markdown/code/NativeChatCodeBlock'

type Transcript = OrchestrationWorkerReadTranscriptResult['transcript']

/** Read only while expanded. Re-read the tail because live messages can change in place. */
function useWorkerTranscript(target: RuntimeClientTarget, dispatchId: string, running: boolean) {
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const { isVisible } = useContext(NativeChatToolRunWindowContext)
  const [transcript, setTranscript] = useState<Transcript | null>()
  useEffect(() => {
    if (!isVisible) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const stop = installWindowVisibilityTimeoutPoller({
      getDelayMs: () => (running ? 3000 : null),
      run: async ({ trigger }) => {
        try {
          const result = await callRuntimeRpc<OrchestrationWorkerReadTranscriptResult>(
            environmentId === null ? { kind: 'local' } : { kind: 'environment', environmentId },
            'orchestration.workerRead',
            { dispatch: dispatchId, source: 'transcript', limit: 24 },
            { signal, background: trigger !== 'install' }
          )
          if (!signal.aborted) {
            setTranscript(result.transcript)
          }
        } catch {
          if (!signal.aborted) {
            setTranscript((previous) => previous ?? null)
          }
        }
      }
    })
    return () => {
      stop()
      controller.abort()
    }
  }, [environmentId, dispatchId, running, isVisible])
  return transcript
}

export function NativeChatInlineWorker({
  target,
  dispatchId,
  label,
  worker
}: {
  target: RuntimeClientTarget
  dispatchId: string
  label: string
  worker?: OrchestrationSessionWorker
}): React.JSX.Element {
  const t = useTranslate()
  const transcript = useWorkerTranscript(
    target,
    dispatchId,
    Boolean(worker && sessionWorkerIsRunning(worker))
  )
  return (
    <div className="mb-1 ml-5 min-w-0 space-y-1 px-2 text-chat-foreground [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-2 text-xs text-chat-foreground-faint">
        {t('components.native-chat.agentMessage.recentActivity', 'Recent activity')}
        <Button
          type="button"
          size="xs"
          variant="ghost-inset"
          onClick={() =>
            openOrchestrationWorker(
              worker ?? { dispatchId, title: label, chatSessionId: null, worktreeId: null },
              target
            )
          }
        >
          {t('components.native-chat.agentMessage.openInTab', 'Open in tab')}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </Button>
      </div>
      {transcript === null ? (
        <p className="text-xs text-chat-foreground-faint">
          {t(
            'components.native-chat.agentMessage.activityUnavailable',
            'Could not load recent activity.'
          )}
        </p>
      ) : transcript ? (
        <InlineWorkerActivity transcript={transcript} dispatchId={dispatchId} />
      ) : (
        <span className="text-xs text-chat-foreground-faint">
          {t('components.native-chat.loadingEarlier', 'Loading…')}
        </span>
      )}
    </div>
  )
}

function InlineWorkerActivity({
  transcript,
  dispatchId
}: {
  transcript: Transcript
  dispatchId: string
}) {
  const t = useTranslate()
  const rows = transcript.messages.flatMap((message) => {
    // The parent already shows the task; don't render the injected dispatch preamble.
    const text = message.role === 'assistant' ? nativeChatMessageCopyText(message) : ''
    const calls = new Map<string, string>()
    for (const call of message.blocks) {
      if (call.type === 'tool-call') {
        const { verb, target } = nativeChatToolLineLabel(call)
        const label = [verb ? nativeChatToolRowVerb(verb, t) : call.name, target]
          .filter(Boolean)
          .join(' ')
        calls.set(call.callId ?? label, label)
      }
    }
    if (!text && !calls.size) {
      return []
    }
    return [
      <div key={message.id} className="min-w-0">
        {text ? (
          <NativeChatMarkdown
            rowKey={`${dispatchId}:${message.id}`}
            content={text}
            variant="document"
            className="text-sm"
            renderCodeBlock={NativeChatCodeBlock}
          />
        ) : null}
        {Array.from(calls, ([key, label]) => (
          <div key={key} className="truncate text-xs text-chat-foreground-faint">
            {label}
          </div>
        ))}
      </div>
    ]
  })
  return rows.length ? (
    <div className="scrollbar-sleek max-h-72 space-y-1 overflow-y-auto overscroll-contain">
      {rows}
    </div>
  ) : (
    <p className="text-xs text-chat-foreground-faint">
      {t('components.native-chat.agentMessage.noActivity', 'No recent messages or tool calls.')}
    </p>
  )
}
