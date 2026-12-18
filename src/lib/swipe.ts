import type { SwipeDistance } from '../types'

export interface SwipeDistanceOption {
  key: SwipeDistance
  label: string
  description: string
  px: number
}

/** 左右滑动切题的距离档位：数值越小越灵敏 */
export const SWIPE_DISTANCE_OPTIONS: SwipeDistanceOption[] = [
  { key: 'short', label: '短', description: '轻轻一滑就切换', px: 24 },
  { key: 'medium', label: '中', description: '标准手感', px: 40 },
  { key: 'long', label: '长', description: '滑远一点才切换', px: 60 },
]

export const DEFAULT_SWIPE_DISTANCE: SwipeDistance = 'short'

export function swipeThresholdPx(distance: SwipeDistance | undefined): number {
  return (
    SWIPE_DISTANCE_OPTIONS.find((item) => item.key === distance)?.px ??
    SWIPE_DISTANCE_OPTIONS[0].px
  )
}
