/**
 * 游戏内时间。
 *
 * 一天 14 分钟真实时间，从早上 6:20 鸡叫开始。
 * 时间只在玩家行动时流逝——这是设计里定死的：站在院里发呆，钟不走。
 */

import { YEAR_DAYS } from './calendar'

export type Phase = 'dawn' | 'morning' | 'noon' | 'afternoon' | 'dusk' | 'night'

export class GameClock {
  /** 0 ~ 1440 分钟 */
  minutes = 6 * 60 + 20
  /** 这一年里的第几天（1 ~ YEAR_DAYS） */
  day = 1
  /** 第几年。一年过完自动进下一年，日历重新从腊月走 */
  year = 1
  /** 一整天对应多少真实秒 */
  dayLengthSeconds = 840
  paused = false

  reset() {
    this.minutes = 6 * 60 + 20
    this.day = 1
    this.year = 1
    this.paused = false
  }

  /** 进到下一天；第 YEAR_DAYS 天过完就翻年 */
  private nextDay() {
    this.day++
    if (this.day > YEAR_DAYS) {
      this.day = 1
      this.year++
    }
  }

  advance(dtReal: number) {
    if (this.paused) return
    const gameMinutes = (dtReal / this.dayLengthSeconds) * 1440
    this.minutes += gameMinutes
    while (this.minutes >= 1440) {
      this.minutes -= 1440
      this.nextDay()
    }
  }

  /** 这一帧过去了多少游戏小时，给状态系统用 */
  hoursThisFrame(dtReal: number) {
    return (dtReal / this.dayLengthSeconds) * 24
  }

  get hourFloat() {
    return this.minutes / 60
  }

  get hhmm() {
    const h = Math.floor(this.minutes / 60)
    const m = Math.floor(this.minutes % 60)
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  }

  get phase(): Phase {
    const h = this.hourFloat
    if (h < 5.5) return 'night'
    if (h < 7.5) return 'dawn'
    if (h < 11) return 'morning'
    if (h < 14) return 'noon'
    if (h < 17.5) return 'afternoon'
    if (h < 19) return 'dusk'
    return 'night'
  }

  /** 直接跳到某个时刻（睡觉、早晨起床用） */
  setTime(hour: number, minute = 0) {
    this.minutes = hour * 60 + minute
  }

  /** 睡一觉到第二天早上 */
  sleepTo(hour = 6, minute = 20) {
    this.nextDay()
    this.minutes = hour * 60 + minute
  }
}

/**
 * 根据时刻算太阳方向、颜色、强度。
 * 6 点东边升，18 点西边落，夜里留一点月光。
 */
export interface SunState {
  dir: [number, number, number]
  color: [number, number, number]
  intensity: number
  /** 0 夜，1 正午 */
  daylight: number
  ambient: number
}

export function computeSun(hourFloat: number): SunState {
  const h = hourFloat

  // 白昼 6:00 → 18:00
  const t = (h - 6) / 12
  const isDay = t > 0 && t < 1

  if (!isDay) {
    // 夜里：一点冷月光，从反方向来
    return {
      dir: [0.35, 0.55, -0.75],
      color: [0.42, 0.52, 0.78],
      intensity: 0.35,
      daylight: 0,
      ambient: 0.1,
    }
  }

  const elev = Math.sin(t * Math.PI) // 0 → 1 → 0
  // 从东偏南升起到西偏北落下
  const azim = Math.PI * (0.18 + t * 0.64)
  const dir: [number, number, number] = [
    Math.cos(azim) * 1.0,
    Math.max(0.12, elev * 1.35),
    -Math.sin(azim) * 0.85,
  ]
  const len = Math.hypot(dir[0], dir[1], dir[2])
  dir[0] /= len
  dir[1] /= len
  dir[2] /= len

  // 越靠近地平线越橙
  const warm = 1 - Math.min(1, elev * 1.6)
  const color: [number, number, number] = [
    1.0,
    0.86 + (1 - warm) * 0.06,
    0.68 + (1 - warm) * 0.2,
  ]

  return {
    dir,
    color,
    intensity: 0.9 + elev * 3.6,
    daylight: elev,
    ambient: 0.18 + elev * 0.32,
  }
}
