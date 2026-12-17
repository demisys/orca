import { appStoreActions } from '@/store/actions'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentChannel } from '../../../../shared/agent-session/agent-channels'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import {
  fixtureParam,
  installFixtureTeammates
} from '../native-chat/native-chat-timeline-fixture-data'
import AgentChannelPage from './AgentChannelPage'
import { ChannelSidebar } from './ChannelSidebar'

const now = Date.parse('2026-12-10T10:42:00Z')
const agents = [
  {
    alias: 'iOS',
    harness: 'freehand',
    model: 'gpt-6.3-astra',
    effort: 'max',
    name: 'Mobile client',
    branch: 'feature/auth',
    pr: 482,
    prompt: 'Run an independent review of the new login flow.',
    reply:
      'The token refresh can run twice when the app returns to the foreground. I also found that signing out leaves a cached user profile.'
  },
  {
    alias: 'Android',
    harness: 'claude',
    name: 'Android',
    branch: 'deep-links',
    pr: 291,
    prompt: 'Commit the navigation changes and start on deep links.',
    reply: ''
  },
  {
    alias: 'Server',
    harness: 'claude',
    model: 'claude-opus-4-8',
    effort: 'high',
    name: 'Backend',
    branch: 'api/session',
    pr: 847,
    prompt: 'Check the API contract and run the tests.',
    reply: 'All 28 tests passed. The session endpoint is ready for integration testing.'
  }
]
const channel: AgentChannel = {
  id: 'mobile',
  name: 'Mobile App',
  members: agents.map(({ alias }) => ({
    executionHostId: 'local',
    worktreeId: `${alias}::/demo/${alias}`,
    sessionId: `session-${alias}`,
    alias
  }))
}
const tabs: Tab[] = channel.members.map(({ worktreeId, sessionId, executionHostId }, i) => ({
  id: `tab-${i}`,
  entityId: sessionId,
  groupId: `group-${i}`,
  worktreeId,
  executionHostId,
  contentType: 'agent-session',
  label: agents[i].name,
  customLabel: null,
  color: null,
  sortOrder: 0,
  createdAt: now,
  agentSessionAgent: agents[i].harness
}))
const sessions = channel.members.map(({ worktreeId, sessionId }, i) => ({
  workspaceId: worktreeId,
  sessionId,
  agent: agents[i].harness,
  model: agents[i].model,
  effort: agents[i].effort,
  status: i === 1 ? 'attention' : 'idle',
  latestPrompt: agents[i].prompt,
  lastAssistantMessage: agents[i].reply,
  updatedAt: now + i * 60000,
  ...(i === 0
    ? {
        awaitsAnswer: true,
        awaitsQuestion: {
          itemId: 'question',
          text: 'Should I fix both findings before the next build?'
        }
      }
    : i === 1
      ? { awaitsApproval: { tool: 'Bash', input: 'git commit -m "Update navigation"' } }
      : { turnOutcome: 'success' })
}))
function options(params: unknown) {
  const session = sessions.find((s) => s.sessionId === fixtureParam(params, 'sessionId'))
  const history = [8, 18, 29, 34, 41, 15, 24, 42].map((percentage, index) => ({
    turn: index + 1,
    percentage,
    usedTokens: percentage * 2000,
    windowTokens: 200_000,
    estimated: true
  }))
  const capturedAt = Date.now()
  return {
    current: { model: session?.model, effort: session?.effort },
    models: [{ id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', efforts: [], isDefault: true }],
    contextUsage:
      session?.agent === 'freehand'
        ? {
            current: {
              window: { tokens: 200_000, capturedAt },
              used: {
                kind: 'estimate',
                capturedAt,
                usage: {
                  inputTokens: 84_000,
                  outputTokens: 200,
                  cacheCreationInputTokens: 0,
                  cacheReadInputTokens: 0
                }
              }
            },
            history
          }
        : undefined
  }
}
function history(params: unknown) {
  const sessionId = fixtureParam(params, 'sessionId')
  const index = sessions.findIndex((s) => s.sessionId === sessionId)
  const agent = agents[index]
  const messages = [agent.prompt, agent.reply].filter(Boolean).map((text, i) => ({
    itemId: i ? 'answer' : agentJournalSubmissionKey('prompt'),
    sequence: i * 2 + 1,
    turnScope: { kind: 'turn', turnItemId: 'turn' },
    revision: 1,
    observedAt: now + (index + (i ? 0 : -5)) * 60000,
    body: { kind: 'message', role: i ? 'assistant' : 'user', blocks: [{ type: 'text', text }] }
  }))
  const capturedAt = Date.now()
  const items = [
    messages[0],
    {
      itemId: 'turn',
      sequence: 2,
      revision: 1,
      observedAt: messages[0].observedAt,
      body: {
        kind: 'turn',
        turnId: 'turn',
        userItemId: messages[0].itemId,
        state: agent.reply ? 'completed' : 'running',
        contextUsage:
          agent.harness === 'claude' && agent.reply
            ? {
                used: {
                  kind: 'report',
                  model: agent.model,
                  percentage: 28,
                  usedTokens: 56_000,
                  windowTokens: 200_000,
                  capturedAt,
                  categories: []
                },
                promptCache: { kind: 'warm', refreshedAt: capturedAt - 60_000, ttlSeconds: 3600 }
              }
            : undefined
      }
    },
    ...messages.slice(1)
  ]
  const cursor = { epoch: 'demo', sequence: items.length }
  return {
    sessionId,
    epoch: 'demo',
    fence: 1,
    direction: 'tail',
    items,
    submissions: [
      {
        clientMessageId: 'prompt',
        dispatchState: 'accepted',
        options: { model: agent.model, effort: agent.effort }
      }
    ],
    removedItemIds: [],
    window: { oldest: cursor, newest: cursor, nextCursor: cursor },
    liveCursor: cursor,
    hasOlder: false,
    hasNewer: false
  }
}
function preview(width: number, sidebar: boolean) {
  return defineFixture({
    width,
    store: {
      activeView: 'channels',
      selectedChannelId: channel.id,
      agentChannels: [
        channel,
        { id: 'auth', name: 'Authentication', members: [channel.members[0]] }
      ],
      worktreesByRepo: Object.fromEntries(
        channel.members.map((m, i) => [
          m.alias,
          [
            makeWorktree({
              id: m.worktreeId,
              repoId: m.alias,
              path: `/demo/${m.alias}`,
              displayName: agents[i].name,
              branch: agents[i].branch,
              linkedPR: agents[i].pr,
              hostId: 'local'
            })
          ]
        ])
      ),
      unifiedTabsByWorktree: Object.fromEntries(tabs.map((tab) => [tab.worktreeId, [tab]]))
    },
    setup: () => {
      appStoreActions.setChannelDraft(channel.id, {
        recipients: [channel.members[0]],
        text: 'Fix both issues and run another review.'
      })
      installFixtureTeammates([], {
        'agentSession.hold': () => ({ ok: true }),
        'agentSession.release': () => ({ ok: true }),
        'agentSession.subscribeStatus': () => ({ type: 'snapshot', sessions }),
        'agentSession.options': options,
        'agentSession.history': (params) => ({ ok: true, page: history(params) }),
        'agentSession.subscribe': (params) => ({
          type: 'snapshot',
          sessionId: fixtureParam(params, 'sessionId'),
          page: history(params),
          fence: 1
        })
      })
    },
    render: () => (
      <div className="flex h-[760px] bg-background">
        {sidebar && (
          <div className="flex w-56 shrink-0 flex-col border-r bg-sidebar">
            <ChannelSidebar onOpen={() => {}} />
          </div>
        )}
        <ConfirmationDialogProvider>
          <AgentChannelPage />
        </ConfirmationDialogProvider>
      </div>
    )
  })
}
export const conversation = preview(1090, true)
export const narrow = preview(390, false)
