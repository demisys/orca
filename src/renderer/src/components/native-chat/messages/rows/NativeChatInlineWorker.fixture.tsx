import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { projectStructuredAgentStartItem } from '../../../../../../shared/native-chat/transcript/messages/structured-agent-start-projection'
import { NativeChatWorkersContext } from '../../native-chat-workers-context'
import { MessageRow } from './NativeChatMessageRow'

const workspace = 'review-project'
const started = projectStructuredAgentStartItem({
  itemId: 'review-started',
  revision: 1,
  sequence: 8,
  observedAt: 1_800_000_000_000,
  body: {
    kind: 'agent-start',
    inline: true,
    dispatchId: 'review-dispatch',
    task: 'Review the share dialog change and run its tests.',
    worker: {
      party: { address: 'term_worker', terminalHandle: 'term_worker', orcaSessionId: null },
      name: 'Share dialog review',
      agent: 'codex'
    }
  }
})!
const workers = [
  {
    dispatchId: 'review-dispatch',
    taskId: 'task',
    runId: 'run',
    title: 'Share dialog review',
    agent: 'codex',
    state: 'completed' as const,
    liveness: 'exited' as const,
    host: 'local' as const,
    worktreeId: workspace,
    address: 'term_worker',
    paneKey: null,
    chatSessionId: 'review',
    startedAt: 1_800_000_000_000,
    settledAt: 1_800_000_060_000,
    summary: 'Found one issue with the retry button.'
  }
]
function inlineReview() {
  return (
    <NativeChatWorkersContext.Provider value={workers}>
      <div className="native-chat-appearance bg-chat-pane p-4">
        <MessageRow
          message={started}
          expandSignal={false}
          onScrollMessageToTop={() => {}}
          runtimeContext={{ worktreeId: workspace, worktreePath: null, target: { kind: 'local' } }}
        />
      </div>
    </NativeChatWorkersContext.Provider>
  )
}

export const inlineReviewCollapsed = defineFixture({ width: 560, render: inlineReview })
export const inlineReviewExpanded = defineFixture({
  width: 340,
  render: inlineReview,
  setup: () => {
    const call = window.api.runtime.call
    window.api.runtime.call = async (request) => {
      if (request.method !== 'orchestration.workerRead') {
        return call(request)
      }
      const messages = [
        {
          id: 'check',
          role: 'assistant',
          blocks: [
            {
              type: 'tool-call',
              name: 'Read',
              state: 'completed',
              input: { file_path: 'ShareDialog.tsx' }
            }
          ]
        },
        {
          id: 'finding',
          role: 'assistant',
          blocks: [
            { type: 'text', text: 'The **Retry** button stays disabled after a failed request.' }
          ]
        }
      ]
      return {
        id: 'inline',
        ok: true,
        _meta: { runtimeId: 'fixture' },
        result: { source: 'transcript', transcript: { messages } }
      }
    }
  },
  interact: async (frame) => {
    frame.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click()
    await new Promise(requestAnimationFrame)
  }
})
