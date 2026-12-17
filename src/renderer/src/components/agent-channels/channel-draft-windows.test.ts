// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { createMemoryNativeChatComposerDraftStorage } from '../native-chat/drafts/native-chat-composer-draft-storage'

const one = {
  alias: 'ios',
  sessionId: 'session-ios',
  worktreeId: 'folder:app',
  executionHostId: 'local'
} as const
const two = { ...one, alias: 'android', sessionId: 'session-android' }
const members = [one, two]
const scope = 'channel:mobile'
const close: (() => void)[] = []

afterEach(() => {
  for (const dispose of close.splice(0)) {
    dispose()
  }
  localStorage.clear()
})

// Separate in-memory drafts, one shared database and recovery journal.
async function openWindow(storage: ReturnType<typeof createMemoryNativeChatComposerDraftStorage>) {
  vi.resetModules()
  const { createUIStore } = await import('@/store/slices/ui/ui-slice-test-harness')
  const { setNativeChatComposerDraftStorageForTests } =
    await import('../native-chat/drafts/native-chat-composer-draft-storage')
  const { hydrateNativeChatComposerDrafts } =
    await import('../native-chat/drafts/native-chat-composer-draft-load')
  const { clearNativeChatComposerDraftsForTests } =
    await import('../native-chat/drafts/native-chat-draft-reset')
  const { nativeChatComposerDraftWriteSettled } =
    await import('../native-chat/drafts/native-chat-composer-draft-persistence')
  const { isChannelDraftCheckpointed } =
    await import('../native-chat/drafts/native-chat-channel-draft')
  setNativeChatComposerDraftStorageForTests(storage)
  await hydrateNativeChatComposerDrafts()
  const store = createUIStore()
  const state = store.getState()
  state.updateAgentChannels(() => [{ id: 'mobile', name: 'Mobile', members }])
  close.push(state.watchChannelDraft('mobile'), clearNativeChatComposerDraftsForTests)
  const read = () => store.getState().channelDrafts.mobile
  return {
    set: state.setChannelDraft.bind(null, 'mobile'),
    read,
    flush: () => nativeChatComposerDraftWriteSettled(scope),
    checkpoint: () => isChannelDraftCheckpointed(scope, read())
  }
}

it.each(['full', 'partial'])(
  'preserves new typing when a %s receipt commits before its flush',
  async (delivery) => {
    const storage = createMemoryNativeChatComposerDraftStorage()
    const sender = await openWindow(storage)
    sender.set({ text: 'Plan', recipients: members, sending: true })
    await sender.flush()
    const editor = await openWindow(storage)
    editor.set({ text: 'New plan', recipients: members })
    sender.set(
      delivery === 'full'
        ? { text: '', recipients: [], notice: 'Sent' }
        : { text: 'Plan', recipients: [two], error: 'Returned' }
    )
    await sender.flush()
    await editor.flush()
    expect.soft(editor.read().text).toBe('New plan')
    expect(await storage.read(scope)).toMatchObject({
      text: 'New plan',
      channelRecipients: members
    })
  }
)

it('recovers only unsent recipients when a large prompt fits the host but its receipt write fails', async () => {
  const storage = createMemoryNativeChatComposerDraftStorage()
  const sender = await openWindow(storage)
  const text = 'x'.repeat(257_000)
  sender.set({ text, recipients: members, sending: true })
  await sender.flush()
  const other = await openWindow(storage)
  storage.refuseWrites = true
  sender.set({ text, recipients: [two], error: 'Returned' })
  expect(await sender.flush()).toBe(false)
  storage.refuseWrites = false
  expect.soft(await other.checkpoint()).toBe(false)
  await other.flush()
  expect(other.read().recipients).toEqual([two])
  expect(other.read().text.length).toBe(257_000)
  expect(await other.checkpoint()).toBe(true)
})
