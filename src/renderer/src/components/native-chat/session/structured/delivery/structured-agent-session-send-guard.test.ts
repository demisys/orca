import { expect, it } from 'vitest'
import { resetStructuredAgentSessionSendsForTests } from './structured-agent-session-message-sender'
import { getStructuredAgentSessionPendingSends } from './structured-agent-session-pending-sends'
import { mocks, SESSION, send } from './structured-agent-session-message-sender.test-fixture'

it('returns a reserved message if permission expires during its fence read', async () => {
  const fence = Promise.withResolvers<{ ok: true; page: { fence: number } }>()
  mocks.call.mockReturnValueOnce(fence.promise).mockResolvedValueOnce({
    ok: true,
    fence: 1,
    cursor: { epoch: 'e', sequence: 1 },
    value: { queued: { queueId: 'accepted' } }
  })
  try {
    let allowed = true
    const sent = send('Plan', { callerKeepsText: true, canIssue: () => allowed })
    allowed = false
    fence.resolve({ ok: true, page: { fence: 1 } })
    expect(await sent.outcome).toBe('returned')
  } finally {
    resetStructuredAgentSessionSendsForTests()
  }
})

it('keeps paired channel sends out of a local transcript with the same session id', async () => {
  const fence = Promise.withResolvers<{ ok: true; page: { fence: number } }>()
  mocks.call.mockReturnValueOnce(fence.promise)
  try {
    const sent = send('Remote only', {
      target: { kind: 'environment', environmentId: 'build' },
      callerKeepsText: true,
      canIssue: () => false
    })
    expect.soft(getStructuredAgentSessionPendingSends(SESSION)).toHaveLength(0)
    fence.resolve({ ok: true, page: { fence: 1 } })
    expect(await sent.outcome).toBe('returned')
  } finally {
    resetStructuredAgentSessionSendsForTests()
  }
})
