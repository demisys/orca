import { matchesChannelInput } from '@/components/native-chat/drafts/native-chat-channel-draft'
import {
  addressKey,
  isAgentChannel,
  mergeChannelReads,
  type ChannelReadStamps,
  type AgentChannel,
  type ChannelMember
} from '../../../../../shared/agent-session/agent-channels'
import type { PersistedUIState } from '../../../../../shared/orca-profiles/persisted-ui-state-types'
import { channelDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { deleteNativeChatComposerDraft } from '@/components/native-chat/drafts/native-chat-composer-draft-removal'
import type { UISliceGet, UISliceSet } from './ui-slice-contract'

export type ChannelDraft = {
  text: string
  recipients: ChannelMember[]
  references?: ChannelMember[]
  sending?: boolean
  error?: string
  notice?: string
}

export type ChannelSlice = {
  agentChannels: AgentChannel[]
  agentChannelReadStamps: ChannelReadStamps
  recordChannelReads: (id: string, stamps: Map<string, string>) => void
  selectedChannelId: string | null
  channelDrafts: Record<string, ChannelDraft>
  closeChannelPage: () => void
  openAgentChannel: (id: string) => void
  updateAgentChannels: (update: (channels: AgentChannel[]) => AgentChannel[]) => void
  setChannelDraft: (id: string, draft: ChannelDraft) => void
  watchChannelDraft: (id: string) => () => void
}

export function hydrateAgentChannels(ui: PersistedUIState) {
  const agentChannels = Array.isArray(ui.agentChannels)
    ? ui.agentChannels.filter(isAgentChannel)
    : []
  return {
    agentChannels,
    agentChannelReadStamps: mergeChannelReads(agentChannels, ui.agentChannelReadStamps)
  }
}

export function createChannelActions(set: UISliceSet, get: UISliceGet): ChannelSlice {
  function restoreChannelDraft(id: string) {
    const scope = channelDraftScopeKey(id)
    const { text, channelRecipients, channelReferences } = readNativeChatComposerDraft(scope)
    const { channelDrafts, agentChannels } = get()
    const draft = channelDrafts[id]
    if (
      !agentChannels.some((c) => c.id === id) ||
      ((draft?.text ?? '') === text &&
        draft?.references === channelReferences &&
        (draft?.recipients.length ? draft.recipients : undefined) === channelRecipients)
    ) {
      return
    }
    set({
      channelDrafts: {
        ...channelDrafts,
        [id]: { text, recipients: channelRecipients ?? [], references: channelReferences }
      }
    })
  }

  return {
    agentChannels: [],
    agentChannelReadStamps: {},
    recordChannelReads: (id, stamps) => {
      const { agentChannels, agentChannelReadStamps } = get()
      const channel = agentChannels.find((c) => c.id === id)
      if (!channel) {
        return
      }
      const saved = agentChannelReadStamps[id]
      let next = saved
      for (const member of channel.members) {
        const key = addressKey(member)
        const stamp = stamps.get(key)
        if (stamp && (saved?.[key] ?? member.readStamp) !== stamp) {
          if (next === saved) {
            next = { ...saved }
          }
          next[key] = stamp
        }
      }
      if (next !== saved) {
        set({ agentChannelReadStamps: { ...agentChannelReadStamps, [id]: next } })
      }
    },
    selectedChannelId: null,
    channelDrafts: {},
    closeChannelPage: () => set({ activeView: 'terminal' }),
    openAgentChannel: (id) => set({ selectedChannelId: id, activeView: 'channels' }),
    updateAgentChannels: (update) => {
      const current = get()
      const agentChannels = update(current.agentChannels)
      if (agentChannels === current.agentChannels) {
        return
      }
      const agentChannelReadStamps = mergeChannelReads(
        agentChannels,
        current.agentChannelReadStamps
      )
      const removed = current.agentChannels.filter(
        (c) => !agentChannels.some((next) => next.id === c.id)
      )
      const drafts = removed.length ? { ...current.channelDrafts } : current.channelDrafts
      for (const { id } of removed) {
        delete drafts[id]
      }
      set({ agentChannels, agentChannelReadStamps, channelDrafts: drafts })
      for (const { id } of removed) {
        deleteNativeChatComposerDraft(channelDraftScopeKey(id))
      }
    },
    setChannelDraft: (id, draft) => {
      const state = get()
      if (!state.agentChannels.some((c) => c.id === id)) {
        return
      }
      const previous = state.channelDrafts[id]
      const scope = channelDraftScopeKey(id)
      set({ channelDrafts: { ...state.channelDrafts, [id]: draft } })
      const receipt = previous?.sending && Boolean(draft.sending || draft.error || draft.notice)
      if (receipt) {
        if (!matchesChannelInput(scope, previous)) {
          restoreChannelDraft(id)
          return
        }
        if (draft.recipients === previous.recipients) {
          return
        }
      }
      updateNativeChatComposerDraft(
        scope,
        {
          text: draft.text,
          channelRecipients: draft.recipients.length ? draft.recipients : undefined,
          channelReferences: draft.references,
          channelReceipt: receipt
        },
        draft.sending || draft.error || draft.notice ? 'immediate' : 'deferred'
      )
    },
    watchChannelDraft: (id) => {
      restoreChannelDraft(id)
      return subscribeToNativeChatComposerDraft(channelDraftScopeKey(id), () =>
        restoreChannelDraft(id)
      )
    }
  }
}
