import type {
  AgentChannel,
  ChannelMember
} from '../../../../../shared/agent-session/agent-channels'
import type { UISliceGet, UISliceSet } from './ui-slice-contract'

export type ChannelDraft = {
  text: string
  recipients: ChannelMember[]
  sending?: boolean
  error?: string
  notice?: string
}

export type ChannelSlice = {
  agentChannels: AgentChannel[]
  selectedChannelId: string | null
  channelDrafts: Record<string, ChannelDraft>
  closeChannelPage: () => void
  openAgentChannel: (id: string) => void
  updateAgentChannels: (update: (channels: AgentChannel[]) => AgentChannel[]) => void
  setChannelDraft: (id: string, draft: ChannelDraft) => void
}

export function createChannelActions(set: UISliceSet, get: UISliceGet): ChannelSlice {
  return {
    agentChannels: [],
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
      if (agentChannels.length >= current.agentChannels.length) {
        set({ agentChannels })
        return
      }
      const drafts = { ...current.channelDrafts }
      for (const id of Object.keys(drafts)) {
        if (!agentChannels.some((c) => c.id === id)) {
          delete drafts[id]
        }
      }
      set({ agentChannels, channelDrafts: drafts })
    },
    setChannelDraft: (id, draft) =>
      set((state) =>
        state.agentChannels.some((c) => c.id === id)
          ? {
              channelDrafts: { ...state.channelDrafts, [id]: draft }
            }
          : state
      )
  }
}
