import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  contextChartIndex,
  contextPointReadout,
  type ContextChartSelection,
  type ContextUsageChart
} from '../../../../../shared/native-chat/native-chat-context-chart'

export function ContextPlot({
  chart,
  mini = false,
  cold = false
}: {
  chart: ContextUsageChart
  mini?: boolean
  cold?: boolean
}): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className={cn('overflow-visible', mini ? 'h-4 w-5' : 'size-full', cold && 'opacity-70')}
    >
      <path d={chart.area} fill="currentColor" opacity={mini ? 0.18 : 0.08} />
      <path
        d={chart.path}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={cold ? '2 2' : undefined}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export function NativeChatContextChart({ chart }: { chart: ContextUsageChart }): React.JSX.Element {
  const t = useTranslate()
  const [selection, setSelection] = useState<ContextChartSelection | null>(null)
  const { points, ceiling, peak } = chart
  const last = points.length - 1
  const index = contextChartIndex(points, selection)
  const select = (next: number) =>
    setSelection({ points, index: Math.max(0, Math.min(next, last)) })
  const active = points[index]
  const turn = (n: number) =>
    t('components.native-chat.contextUsage.turn', 'Turn {{turn}}', { turn: String(n) })
  const compacted = t('components.native-chat.contextUsage.compaction', 'Compaction')
  const trim = t('components.native-chat.contextUsage.trim', 'Trim')
  const change = active.change === 'compaction' ? compacted : active.change === 'trim' ? trim : null
  const label = [turn(active.turn), change].filter(Boolean).join(' · ')
  const value = contextPointReadout(active)
  const hasCompaction = points.some((p) => p.change === 'compaction')
  const hasTrim = points.some((p) => p.change === 'trim')
  return (
    <div className="mt-3 text-2xs tabular-nums text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="font-medium text-foreground">
          {t('components.native-chat.contextUsage.history', 'Context history')}
        </span>
        <span>
          {t('components.native-chat.contextUsage.peak', 'Peak in view {{percent}}%', {
            percent: String(peak)
          })}
        </span>
      </div>
      <div className="relative mt-4 ml-9 mr-1 h-24 rounded-sm focus-within:ring-2 focus-within:ring-ring">
        {[ceiling, ceiling / 2, 0].map((tick) => (
          <div
            key={tick}
            className="absolute inset-x-0 border-t border-border"
            style={{ top: `${100 - (100 * tick) / ceiling}%` }}
          >
            <span className="absolute right-full mr-2 -translate-y-1/2">{tick}%</span>
          </div>
        ))}
        <div className="absolute inset-0 text-foreground">
          <ContextPlot chart={chart} />
        </div>
        {points.map((point) =>
          point.change ? (
            <span
              key={point.id}
              className={cn(
                'absolute size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-foreground',
                point.change === 'trim' ? 'bg-popover' : 'bg-foreground'
              )}
              style={{ top: `${point.y}%`, left: `${point.x}%` }}
            />
          ) : null
        )}
        {selection !== null && (
          <span
            className="absolute inset-y-0 border-l border-dashed border-muted-foreground"
            style={{ left: `${active.x}%` }}
          />
        )}
        <span
          className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-popover bg-foreground"
          style={{ top: `${active.y}%`, left: `${active.x}%` }}
        />
        <input
          type="range"
          min={0}
          max={last}
          value={index}
          aria-valuetext={`${label}, ${value}`}
          aria-label={t('components.native-chat.contextUsage.history', 'Context history')}
          className="absolute inset-0 size-full cursor-crosshair opacity-0"
          onChange={(event) => select(event.currentTarget.valueAsNumber)}
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse') {
              const { left, width } = event.currentTarget.getBoundingClientRect()
              if (width > 0) {
                select(Math.round(((event.clientX - left) / width) * last))
              }
            }
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') {
              setSelection(null)
            }
          }}
          onFocus={() => select(index)}
          onBlur={() => setSelection(null)}
        />
      </div>
      <div className="mt-2 ml-9 flex justify-between">
        <span>{turn(points[0].turn)}</span>
        {points[0].turn !== points[last].turn && <span>{turn(points[last].turn)}</span>}
      </div>
      {selection !== null || (!hasCompaction && !hasTrim) ? (
        <div className="mt-2 flex flex-wrap justify-between gap-x-2 text-foreground">
          <span>{label}</span>
          <span>{value}</span>
        </div>
      ) : (
        <div className="mt-2 flex gap-3">
          {hasCompaction && (
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rotate-45 bg-foreground" />
              {compacted}
            </span>
          )}
          {hasTrim && (
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rotate-45 border border-foreground" />
              {trim}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
