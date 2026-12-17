import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { nativeChatSessionChoiceShortLabel } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from '../native-chat/session/options/controls/native-chat-session-option-labels-text'
import { NativeChatContextUsageRing } from '../native-chat/usage/NativeChatContextUsageRing'
import type { ReplyDetails } from './channel-reply-details'

export function ChannelReplyDetails({ agent, model, effort, usage }: ReplyDetails) {
  const harness = structuredAgentLabel(agent)
  const level = effort && nativeChatSessionChoiceShortLabel(effort, say, 'effort')
  return (
    <div className="ml-auto flex max-w-full min-w-0 items-center gap-1.5 text-xs whitespace-nowrap text-chat-foreground-faint">
      {isTuiAgent(agent) && (
        <span aria-hidden className="inline-flex shrink-0">
          <AgentVariantIcon agent={agent} size={12} />
        </span>
      )}
      <span className="truncate text-chat-foreground" title={harness}>
        {harness}
      </span>
      {model && (
        <>
          <span>·</span>
          <span className="truncate text-chat-foreground" title={model}>
            {model}
          </span>
        </>
      )}
      {level && (
        <span className="truncate" title={level}>
          {level}
        </span>
      )}
      {usage && <NativeChatContextUsageRing usage={usage} />}
    </div>
  )
}
