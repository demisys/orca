import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { ChannelDraft } from '@/store/slices/ui/ui-slice-agent-channels'
import { addressKey, type ChannelMember } from '../../../../shared/agent-session/agent-channels'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'

export function ChannelBroadcastConfirmation({
  confirmation,
  destination,
  disabled,
  onClose,
  onSend
}: {
  confirmation: ChannelDraft
  destination: (member: ChannelMember, full: boolean) => string
  disabled: boolean
  onClose: () => void
  onSend: () => void
}) {
  const t = useTranslate()
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent size="confirm">
        <DialogHeader>
          <DialogTitle>
            {t('channels.confirm', 'Send to {{agentCount}} agents?', {
              agentCount: confirmation.recipients.length
            })}
          </DialogTitle>
          <DialogDescription>
            {t('channels.independentSend', 'Each chat receives the same message independently.')}
          </DialogDescription>
        </DialogHeader>
        <div className="scrollbar-sleek max-h-52 space-y-2 overflow-y-auto text-sm">
          {confirmation.recipients.map((m) => (
            <div className="break-words" key={addressKey(m)}>
              @{m.alias} · {destination(m, true)}
            </div>
          ))}
          <p className="whitespace-pre-wrap break-words rounded-md bg-muted p-2">
            {confirmation.text}
          </p>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={() => onClose()}>
            {t('channels.cancel', 'Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={disabled}
            onClick={() => {
              onClose()
              onSend()
            }}
          >
            {t('channels.send', 'Send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
