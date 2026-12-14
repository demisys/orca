// Virtualizer owns row anchoring (the fallback anchor covers rows it drops); scroll hook owns follow intent. Use container coordinates and never reattach a parked reader from geometry alone.

import { stageBesideStreamedText } from '../../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  elementScroll,
  observeElementOffset,
  useVirtualizer,
  type VirtualItem
} from '@tanstack/react-virtual'
import { isCurrentPlatformIosWeb } from '@/app-shell/platform/ios-web-platform'
import { createProgrammaticScrollMarks } from '@/lib/list-interaction/virtualized-scrolling/programmatic-scroll-marks'
import {
  NATIVE_CHAT_ROW_GAP_PX,
  type NativeChatRowTypography,
  DEFAULT_ROW_TYPOGRAPHY
} from './native-chat-row-height-estimate'
import { nativeChatPinnedRowIndexes, nativeChatTranscriptRange } from './native-chat-pinned-rows'
import { useNativeChatRowMeasure } from './use-native-chat-row-measure'
import { nativeChatSlotKey } from '../../conversation/slots/native-chat-transcript-slot-selection'
import { useNativeChatRestoreFindAnchor } from '../find/NativeChatFindLayoutAnchor'
import type { NativeChatTranscriptSlot } from '../../conversation/slots/native-chat-transcript-slots'
import { useNativeChatViewportAlign } from './use-native-chat-viewport-align'
import type { NativeChatTranscriptWindow } from './native-chat-transcript-window-types'
import { hasUnseenScrollWrite, useNativeChatScrollMargin } from './use-native-chat-scroll-margin'
import { useNativeChatRetiredMeasurements } from './use-native-chat-retired-measurements'
import {
  measureNativeChatRowElement,
  mermaidDiagramCountChanged,
  rowWidthChanged,
  syncVirtualizerKeptRowSizesOnSwap,
  useNativeChatKeptRowSizesEffects,
  useNativeChatKeptRowSizesState
} from './use-native-chat-kept-row-sizes'
import { useNativeChatFallbackAnchor } from './use-native-chat-fallback-anchor'
import { nextKeyedTranscriptState } from '../keyed-transcript-state'
import { geometryOf, type ScrollGeometry } from '../scroll/native-chat-autoscroll'

/** Overscan by row because chat rows vary widely in height and rendering cost. */
export const NATIVE_CHAT_WINDOW_OVERSCAN = 6

const FALLBACK_ROW_PX = 48

// TanStack holds scroll writes during WebKit gestures; the shifted rows must commit before paint.
const WEBKIT_HOLDS_SCROLL_WRITES =
  isCurrentPlatformIosWeb() ||
  (typeof navigator !== 'undefined' &&
    navigator.userAgent.includes('AppleWebKit') &&
    !/Chrome|Chromium|Android/.test(navigator.userAgent))

function coversViewport(
  rows: readonly VirtualItem[],
  count: number,
  top: number,
  bottom: number
): boolean {
  const first = rows.findLastIndex((row) => row.index === 0 || row.start <= top)
  const last = rows.findIndex((row) => row.index === count - 1 || row.end >= bottom)
  // Pinned rows can bracket the viewport without mounting the rows in between.
  return first !== -1 && last >= first && rows[last].index - rows[first].index === last - first
}

export function useNativeChatTranscriptWindow({
  scrollRef,
  slots,
  isVisible,
  revealIndex,
  newRowsMarkerIndex,
  unfoldedForFind = false,
  typography = DEFAULT_ROW_TYPOGRAPHY,
  transcriptKey
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>
  slots: readonly NativeChatTranscriptSlot[]
  isVisible: boolean
  /** Slot the transcript was asked to reveal, or -1. */
  revealIndex: number
  /** Slot drawing the "New" marker, or -1. */
  newRowsMarkerIndex?: number
  unfoldedForFind?: boolean
  /** Chat text scale; gap scales with the text size. */
  typography?: NativeChatRowTypography
  /** Identifies the chat/transcript shown; changing it swaps kept heights and resets measurements. */
  transcriptKey?: string
}): NativeChatTranscriptWindow {
  const [programmaticScrollMarks] = useState(createProgrammaticScrollMarks)
  const pendingApplicationGeometryRef = useRef<ScrollGeometry | null>(null)
  const virtualizerScrollOffset = useRef<(() => number | null | undefined) | null>(null)
  const { scrollMargin, sizerRef } = useNativeChatScrollMargin({
    scrollRef,
    isVisible,
    programmaticScrollMarks,
    scrollOffset: virtualizerScrollOffset
  })
  const pinned = useMemo(
    () => nativeChatPinnedRowIndexes({ count: slots.length, revealIndex, newRowsMarkerIndex }),
    [slots.length, revealIndex, newRowsMarkerIndex]
  )
  // Keep measured offsets through content-only growth to preserve the end anchor; rebuild only on structural changes.
  // Encoded only when the slots change: scroll and range renders reuse it.
  const keySlots = stageBesideStreamedText(slots)
  const encodedItemKeys = useMemo(() => JSON.stringify(keySlots.map(nativeChatSlotKey)), [keySlots])
  const itemKeys = useMemo(() => JSON.parse(encodedItemKeys) as string[], [encodedItemKeys])
  const estimateSize = useCallback(
    (index: number) => slots[index]?.estimatedHeight ?? FALLBACK_ROW_PX,
    [slots]
  )
  const getItemKey = useCallback((index: number) => itemKeys[index] ?? index, [itemKeys])
  // Pinned-set identity must invalidate cached mounted indexes so reveals mount their row; measurement memoization stays separate.
  const rangeExtractor = useCallback(
    (range: { startIndex: number; endIndex: number; overscan: number; count: number }) =>
      nativeChatTranscriptRange(range, pinned),
    [pinned]
  )

  const scaledGapPx = NATIVE_CHAT_ROW_GAP_PX * typography.spacingScale
  const [jumpDrawnAboveState, setJumpDrawnAboveState] = useState<{
    key: string | undefined
    value: number
  }>({ key: transcriptKey, value: 0 })
  const jumpDrawnAbovePx = jumpDrawnAboveState.key === transcriptKey ? jumpDrawnAboveState.value : 0
  const setJumpDrawnAbovePx = useCallback(
    (px: number) =>
      setJumpDrawnAboveState((previous) => nextKeyedTranscriptState(previous, transcriptKey, px)),
    [transcriptKey]
  )
  const { kept, keepRows, initialMeasurementsCache } = useNativeChatKeptRowSizesState(
    typography.spacingScale,
    transcriptKey
  )
  const mountedRows = useRef<readonly VirtualItem[]>([])
  // Keep offscreen sizes as estimates through reflows; ResizeObserver refreshes mounted rows.
  const virtualizer = useVirtualizer({
    count: slots.length,
    getScrollElement: () => scrollRef.current,
    estimateSize,
    getItemKey,
    initialMeasurementsCache,
    measureElement: measureNativeChatRowElement,
    rangeExtractor,
    overscan: NATIVE_CHAT_WINDOW_OVERSCAN,
    // Let React batch overscan updates, but fill a jump beyond the mounted rows before paint.
    useFlushSync: WEBKIT_HOLDS_SCROLL_WRITES,
    observeElementOffset: WEBKIT_HOLDS_SCROLL_WRITES
      ? observeElementOffset
      : (instance, onOffset) =>
          observeElementOffset(instance, (offset, scrolling) => {
            const bottom = offset + (instance.scrollRect?.height ?? 0)
            const { count } = instance.options
            if (scrolling && !coversViewport(mountedRows.current, count, offset, bottom)) {
              flushSync(() => onOffset(offset, scrolling))
            } else {
              onOffset(offset, scrolling)
            }
          }),
    gap: scaledGapPx,
    scrollMargin,
    scrollPaddingStart: jumpDrawnAbovePx, // A jump's row drawn above its top lands by its first line.
    // A hidden pane has no boxes to measure; retain its last visible row sizes.
    useCachedMeasurements: !isVisible,
    anchorTo: 'end',
    followOnAppend: false,
    // Distances are nonnegative: disable geometry-only resize pinning, retaining prepend anchoring.
    scrollEndThreshold: -1,
    // Route measurement/prepend writes through one adapter to track scroll provenance.
    scrollToFn: (offset, options, instance) => {
      const element = instance.scrollElement
      const previous = element?.scrollTop
      elementScroll(offset, options, instance)
      // Capture actual clamped landing before later content growth changes the height; the scroll event arrives asynchronously.
      const landing = element?.scrollTop
      if (element && previous !== undefined && landing !== undefined && landing !== previous) {
        programmaticScrollMarks.mark(landing)
        pendingApplicationGeometryRef.current = geometryOf(element)
      }
    }
  })
  syncVirtualizerKeptRowSizesOnSwap(virtualizer, transcriptKey, kept)
  const virtualItems = virtualizer.getVirtualItems()
  useLayoutEffect(() => {
    mountedRows.current = virtualItems
  }, [virtualItems])
  useLayoutEffect(() => {
    virtualizerScrollOffset.current = () => virtualizer.scrollOffset
  }, [virtualizer])
  useNativeChatKeptRowSizesEffects({
    kept,
    keepRows,
    transcriptKey,
    virtualizer,
    virtualItems
  })

  useNativeChatRetiredMeasurements({ itemKeys, scrollRef, virtualizer, transcriptKey })

  const {
    alignToViewportTop,
    isAlignPending,
    endAlign,
    cancelScroll,
    isAlignHeld,
    pinsEndGrowth,
    releaseEndPin
  } = useNativeChatViewportAlign({
    scrollRef,
    virtualizer,
    programmaticScrollMarks,
    holdJumpDrawnAbove: setJumpDrawnAbovePx,
    itemKeys,
    isVisible,
    transcriptKey
  })
  useNativeChatFallbackAnchor({
    itemKeys,
    scrollRef,
    virtualizer,
    isVisible,
    isAlignPending,
    endAlign
  })

  // Compensate rows above the reader, excluding visible/first jump-target measurements, unseen scroll writes and backward-reader scrolling (except a diagram swapping with its source or a row reflowing at a new width); preserve landed jumps.
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) => {
    const offset = instance.scrollOffset ?? 0
    if (hasUnseenScrollWrite(offset, scrollRef.current)) {
      return false
    }
    if (pinsEndGrowth(item.index, instance.measurementsCache)) {
      return true
    }
    return (
      !(item.index === revealIndex && !instance.itemSizeCache.has(item.key)) &&
      item.end <= offset &&
      (instance.scrollDirection !== 'backward' ||
        !instance.itemSizeCache.has(item.key) ||
        isAlignHeld() ||
        mermaidDiagramCountChanged(instance, item.key) ||
        rowWidthChanged(instance, item.key))
    )
  }

  const scrollToEnd = useCallback(() => {
    const container = scrollRef.current
    if (!isVisible || !container) {
      return
    }
    endAlign()
    // Without windowed rows the virtualizer sees zero height, but unwindowed failure rows may still fill the container.
    if (virtualizer.scrollElement && slots.length > 0) {
      virtualizer.scrollToEnd({ behavior: 'auto' })
      return
    }
    // Use document bottom until layout/windowed rows give the virtualizer a real end target.
    const previous = container.scrollTop
    container.scrollTop = container.scrollHeight
    if (container.scrollTop !== previous) {
      programmaticScrollMarks.mark(container.scrollTop)
    }
  }, [endAlign, isVisible, programmaticScrollMarks, scrollRef, slots.length, virtualizer])

  const restoreScrollOffset = useCallback(
    (offset: number) => {
      const container = scrollRef.current
      if (!isVisible || !container) {
        return
      }
      endAlign()
      if (virtualizer.scrollElement) {
        virtualizer.scrollToOffset(offset, { behavior: 'auto' })
        return
      }
      const previous = container.scrollTop
      container.scrollTop = offset
      if (container.scrollTop !== previous) {
        programmaticScrollMarks.mark(container.scrollTop)
      }
    },
    [endAlign, isVisible, programmaticScrollMarks, scrollRef, virtualizer]
  )

  const consumeProgrammaticScroll = useCallback(
    (event: Event): boolean => {
      const container = scrollRef.current
      if (!container) {
        return false
      }
      return programmaticScrollMarks.consume(
        event,
        container.scrollTop,
        Math.max(0, container.scrollHeight - container.clientHeight)
      )
    },
    [programmaticScrollMarks, scrollRef]
  )

  // Release the virtualizer’s held jump target so later measurements cannot undo reader movement.
  const cancelAlign = useCallback(() => {
    if (isAlignHeld()) {
      cancelScroll()
    }
  }, [isAlignHeld, cancelScroll])
  const restoreFindAnchor = useNativeChatRestoreFindAnchor({
    slots: keySlots,
    scrollRef,
    virtualizer,
    alignToViewportTop,
    restoreScrollOffset
  })

  const takePendingApplicationGeometry = useCallback((): ScrollGeometry | null => {
    const geometry = pendingApplicationGeometryRef.current
    pendingApplicationGeometryRef.current = null
    return geometry
  }, [])

  return {
    virtualItems,
    totalSize: virtualizer.getTotalSize(),
    scrollMargin,
    sizerRef,
    measureRow: useNativeChatRowMeasure(virtualizer, isVisible),
    alignToViewportTop,
    isAlignPending,
    cancelAlign,
    releaseEndPin,
    scrollToEnd,
    restoreScrollOffset,
    markProgrammaticScroll: programmaticScrollMarks.mark,
    consumeProgrammaticScroll,
    takePendingApplicationGeometry,
    reconcileReaderScroll: cancelScroll,
    restoreFindAnchor,
    unfoldedForFind
  }
}
