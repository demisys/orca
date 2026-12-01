import { SquareCode } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Toggle } from '@/components/ui/toggle'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'

/** Claude's launch-only Code Mode: a chip inline, or a labeled row holding the chip elsewhere. */
export function NativeChatCodeModeRow(props: {
  label: string
  layout: 'menu' | 'settings' | 'inline'
  pressed: boolean
  disabled: boolean
  onSet: (value: boolean) => void
}): React.JSX.Element {
  const { label, layout } = props
  const chip = (
    <Toggle
      variant="chip"
      size="xs"
      pressed={props.pressed}
      disabled={props.disabled}
      aria-label={label}
      title={label}
      onPressedChange={props.onSet}
    >
      <SquareCode className="size-3" />
      {say('code')}
    </Toggle>
  )
  return layout === 'inline' ? (
    chip
  ) : (
    <div
      className={cn(
        'flex min-h-7 items-center justify-between gap-3 text-xs text-muted-foreground',
        layout === 'menu' && 'px-2'
      )}
    >
      {label}
      {chip}
    </div>
  )
}
