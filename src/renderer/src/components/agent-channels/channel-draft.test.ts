import { afterEach, expect, it } from 'vitest'
import { createUIStore } from '@/store/slices/ui/ui-slice-test-harness'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from '../native-chat/drafts/native-chat-composer-draft-storage'
import { hydrateNativeChatComposerDrafts } from '../native-chat/drafts/native-chat-composer-draft-load'
import { clearNativeChatComposerDraftsForTests } from '../native-chat/drafts/native-chat-draft-reset'
import {
  flushNativeChatComposerDrafts,
  nativeChatComposerDraftWritesSettled
} from '../native-chat/drafts/native-chat-composer-draft-persistence'
import {
  isNativeChatComposerDraftUnsaved,
  readNativeChatComposerDraft
} from '../native-chat/drafts/native-chat-composer-draft-store'

const first = {
  alias: 'one',
  executionHostId: 'local',
  worktreeId: 'folder:app',
  sessionId: 'chat'
} as const
const other = { ...first, alias: 'two', executionHostId: 'runtime:build' } as const
afterEach(() => clearNativeChatComposerDraftsForTests())

async function start() {
  const storage = createMemoryNativeChatComposerDraftStorage()
  async function restart() {
    clearNativeChatComposerDraftsForTests()
    setNativeChatComposerDraftStorageForTests(storage)
    await hydrateNativeChatComposerDrafts()
  }
  await restart()
  const state = createUIStore().getState()
  state.updateAgentChannels(() => [{ id: 'mobile', name: 'Mobile', members: [first, other] }])
  return { state, storage, restart }
}

it('restores only the unsent addresses with the text after partial delivery', async () => {
  const { state, restart } = await start()
  state.setChannelDraft('mobile', { text: 'Review', recipients: [first, other], sending: true })
  state.setChannelDraft('mobile', { text: 'Review', recipients: [other], error: 'Returned' })
  expect(await nativeChatComposerDraftWritesSettled()).toBe(true)
  await restart()
  const saved = readNativeChatComposerDraft('channel:mobile')
  expect(saved).toMatchObject({ text: 'Review', channelRecipients: [other] })
  expect(saved).not.toHaveProperty('sending')
  state.setChannelDraft('mobile', { text: '', recipients: [], notice: 'Sent' })
  await nativeChatComposerDraftWritesSettled()
  await restart()
  expect(readNativeChatComposerDraft('channel:mobile')).toMatchObject({ text: '' })
})

it('keeps a newer draft when a send settles before the other window’s notification arrives', async () => {
  const { state, storage, restart } = await start()
  state.setChannelDraft('mobile', { text: 'Original', recipients: [first], sending: true })
  await nativeChatComposerDraftWritesSettled()
  await storage.write('channel:mobile', {
    text: 'From another window',
    images: [],
    savedAt: 100,
    channelRecipients: [first]
  })
  state.setChannelDraft('mobile', { text: '', recipients: [], notice: 'Sent' })
  await nativeChatComposerDraftWritesSettled()
  await restart()
  expect(readNativeChatComposerDraft('channel:mobile')).toMatchObject({
    text: 'From another window',
    channelRecipients: [first]
  })
})

it('does not flush a deferred send over another window’s committed draft', async () => {
  const { state, storage, restart } = await start()
  const pending = { text: 'Older', recipients: [first] }
  state.setChannelDraft('mobile', pending)
  await storage.write('channel:mobile', {
    text: 'Newer',
    images: [],
    savedAt: 20,
    channelRecipients: [other]
  })
  state.setChannelDraft('mobile', { ...pending, sending: true })
  await nativeChatComposerDraftWritesSettled()
  state.setChannelDraft('mobile', { text: '', recipients: [], notice: 'Sent' })
  await nativeChatComposerDraftWritesSettled()
  await restart()
  expect(readNativeChatComposerDraft('channel:mobile')).toMatchObject({
    text: 'Newer',
    channelRecipients: [other]
  })
})

it('can checkpoint a partial receipt after an initial write refusal', async () => {
  const { state, storage, restart } = await start()
  storage.refuseWrites = true
  state.setChannelDraft('mobile', { text: 'Plan', recipients: [first, other], sending: true })
  expect(await nativeChatComposerDraftWritesSettled()).toBe(false)
  storage.refuseWrites = false
  state.setChannelDraft('mobile', { text: 'Plan', recipients: [other], error: 'Returned' })
  await nativeChatComposerDraftWritesSettled()
  await restart()
  expect(readNativeChatComposerDraft('channel:mobile')).toMatchObject({
    text: 'Plan',
    channelRecipients: [other]
  })
})

it('tracks a refused removal until a retry commits it, without resurrecting the sent prompt', async () => {
  const { state, storage, restart } = await start()
  state.setChannelDraft('mobile', { text: 'Delivered', recipients: [first], sending: true })
  await nativeChatComposerDraftWritesSettled()
  storage.refuseWrites = true
  state.setChannelDraft('mobile', { text: '', recipients: [], notice: 'Sent' })
  expect(await nativeChatComposerDraftWritesSettled()).toBe(false)
  expect.soft(isNativeChatComposerDraftUnsaved('channel:mobile')).toBe(true)
  storage.refuseWrites = false
  flushNativeChatComposerDrafts()
  expect.soft(await nativeChatComposerDraftWritesSettled()).toBe(true)
  await restart()
  expect(readNativeChatComposerDraft('channel:mobile').text).toBe('')
})
