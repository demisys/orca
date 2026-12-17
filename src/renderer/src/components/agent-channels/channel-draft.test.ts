import { afterEach, expect, it } from 'vitest'
import { createUIStore } from '@/store/slices/ui/ui-slice-test-harness'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from '../native-chat/drafts/native-chat-composer-draft-storage'
import { hydrateNativeChatComposerDrafts } from '../native-chat/drafts/native-chat-composer-draft-load'
import { clearNativeChatComposerDraftsForTests } from '../native-chat/drafts/native-chat-draft-reset'
import { nativeChatComposerDraftWritesSettled } from '../native-chat/drafts/native-chat-composer-draft-persistence'
import { readNativeChatComposerDraft } from '../native-chat/drafts/native-chat-composer-draft-store'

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
