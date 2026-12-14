import { useMemo, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import type { AgentSessionContextPoint } from '../../../../../../src/shared/agent-session/conversation-context/agent-session-context-usage'
import {
  contextChartIndex,
  contextPointReadout,
  contextUsageChart,
  type ContextChartSelection
} from '../../../../../../src/shared/native-chat/native-chat-context-chart'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { spacing, type } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'

export function MobileNativeChatContextChart({
  history
}: {
  history: readonly AgentSessionContextPoint[]
}): React.JSX.Element {
  const { path, area, points, peak } = useMemo(() => contextUsageChart(history), [history])
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const width = useRef(0)
  const [selection, setSelection] = useState<ContextChartSelection | null>(null)
  const last = points.length - 1
  const index = contextChartIndex(points, selection)
  const select = (next: number) => {
    setSelection(next >= last ? null : { points, index: Math.max(0, next) })
  }
  const point = points[index]
  const turn = t('chat.contextUsage.turn', 'Turn {{turn}}', { turn: String(point.turn) })
  const change =
    point.change === 'compaction'
      ? t('chat.contextUsage.compaction', 'Compaction')
      : point.change === 'trim'
        ? t('chat.contextUsage.trim', 'Trim')
        : null
  const value = contextPointReadout(point)
  const title = t('chat.contextUsage.history', 'Context history')
  const maximum = t('chat.contextUsage.peak', 'Peak in view {{percent}}%', {
    percent: String(peak)
  })
  return (
    <Pressable
      style={styles.chart}
      accessibilityRole="adjustable"
      accessibilityLabel={`${title}, ${maximum}`}
      accessibilityValue={{ text: [turn, change, value].filter(Boolean).join(', ') }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === 'increment' || nativeEvent.actionName === 'decrement') {
          select(index + (nativeEvent.actionName === 'increment' ? 1 : -1))
        }
      }}
      onLayout={({ nativeEvent }) => {
        width.current = nativeEvent.layout.width
      }}
      onPress={({ nativeEvent }) => {
        if (width.current > 0 && Number.isFinite(nativeEvent.locationX)) {
          select(Math.round((last * nativeEvent.locationX) / width.current))
        }
      }}
    >
      <View style={styles.row} pointerEvents="none">
        <Text style={styles.text}>{title}</Text>
        <Text style={styles.text}>{maximum}</Text>
      </View>
      <View style={styles.plot} pointerEvents="none">
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <Path d={area} fill={colors.translucentFill} />
          <Path
            d={path}
            fill="none"
            stroke={colors.textPrimary}
            strokeWidth={1.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </Svg>
        {points.map((p, i) =>
          p.change || index === i ? (
            <View
              key={p.id}
              style={[
                styles.marker,
                { left: `${p.x}%`, top: `${p.y}%` },
                p.change ? styles.diamond : styles.circle,
                p.change === 'trim' && styles.trim
              ]}
            />
          ) : null
        )}
      </View>
      <View style={styles.row} pointerEvents="none">
        <Text style={styles.text}>{[turn, change].filter(Boolean).join(' · ')}</Text>
        <Text style={styles.text}>{value}</Text>
      </View>
    </Pressable>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  chart: { gap: spacing.md, marginTop: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.xs },
  text: { ...type.meta, color: colors.textSecondary },
  plot: {
    height: 80,
    borderBottomWidth: 1,
    borderBottomColor: colors.separator,
    borderTopWidth: 1,
    borderTopColor: colors.separator
  },
  marker: {
    position: 'absolute',
    width: 8,
    height: 8,
    marginTop: -4,
    marginLeft: -4,
    borderWidth: 1,
    borderColor: colors.textPrimary,
    backgroundColor: colors.textPrimary
  },
  diamond: { transform: [{ rotate: '45deg' }] },
  circle: { borderRadius: 4 },
  trim: { backgroundColor: colors.sheetGroup }
}))
