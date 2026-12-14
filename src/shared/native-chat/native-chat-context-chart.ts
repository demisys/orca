import { structuralValuesEqualIgnoringUndefined } from '../collections/structural-value-equality'
import type { AgentSessionContextPoint } from '../agent-session/conversation-context/agent-session-context-usage'
import { formatContextTokenCount } from './native-chat-context-usage-summary'

/** Both SVG renderers use a 100 × 100 plot. A measured pre-compaction peak and its drop share one x. */
export function contextUsageChart(history: readonly AgentSessionContextPoint[]) {
  const readings = history.map((point) => {
    const { usedTokens, windowTokens, tokensBefore, percentage } = point
    const share =
      windowTokens && usedTokens !== null ? (100 * usedTokens) / windowTokens : percentage
    const before = tokensBefore && windowTokens ? (100 * tokensBefore) / windowTokens : undefined
    return { point, share, before }
  })
  const peak = Math.max(...readings.map(({ share, before }) => Math.max(share, before ?? 0)))
  const ceiling = Math.max(100, Math.ceil(peak / 10) * 10)
  const y = (share: number) => 100 - (Math.max(0, share) / ceiling) * 100
  const samples = new Map<number, number>()
  let path = ''
  const points = readings.map(({ point, share, before }, index) => {
    const x = (index * 100) / Math.max(1, history.length - 1)
    path += index ? 'L' : 'M'
    if (before !== undefined) {
      path += `${x} ${y(before)}L`
    }
    path += `${x} ${y(share)}`
    const sample = samples.get(point.turn) ?? 0
    samples.set(point.turn, sample + 1)
    return { ...point, id: `${point.turn}:${sample}`, x, y: y(share) }
  })
  return { points, path, area: `${path}V100H0Z`, ceiling, peak: Math.round(peak) }
}

export type ContextUsageChart = ReturnType<typeof contextUsageChart>

export type ContextChartSelection = { points: ContextUsageChart['points']; index: number }

/** Follow the head on new readings, but keep a selection across identical transcript rerenders. */
export function contextChartIndex(
  points: ContextUsageChart['points'],
  selection: ContextChartSelection | null
): number {
  const last = points.length - 1
  return selection &&
    selection.index < last &&
    structuralValuesEqualIgnoringUndefined(selection.points, points)
    ? selection.index
    : last
}

export function contextPointReadout(point: AgentSessionContextPoint): string {
  const percent = `${point.percentage}%`
  if (point.usedTokens === null || point.windowTokens === null) {
    return percent
  }
  const tokens = `${point.estimated ? '≈' : ''}${formatContextTokenCount(point.usedTokens)}`
  return point.tokensBefore
    ? `${formatContextTokenCount(point.tokensBefore)} → ${tokens} (${percent})`
    : `${tokens}/${formatContextTokenCount(point.windowTokens)} (${percent})`
}
