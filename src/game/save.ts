/**
 * 存档与设置。
 *
 * 都存在 localStorage：网页版和以后 Tauri 的 WebView 都能用，不需要额外 IO。
 * 存档只记「人现在在哪、身上什么状况、日子过到哪一天、做过什么」，
 * 不记世界本身——村子是程序生成的，每次进游戏都一模一样。
 */
import type { StatsSnapshot } from './state'

const SAVE_KEY = 'wafang.save.v1'
const SETTINGS_KEY = 'wafang.settings.v1'

export interface SaveData {
  v: 1
  savedAt: number
  year: number
  day: number
  /** 0~1440 */
  minutes: number
  stats: StatsSnapshot
  flags: Record<string, number>
  deeds: string[]
  pos: { x: number; z: number; facing: number }
}

export interface Settings {
  /** 0~1 */
  volume: number
  muted: boolean
  /** 一天多少真实秒 */
  dayLengthSeconds: number
  /** 鼠标灵敏度 0.5~2 */
  sensitivity: number
  /** 相机距离 2.6~11 */
  cameraDist: number
}

export const DAY_LENGTH_OPTIONS = [480, 840, 1680] as const

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.5,
  muted: false,
  dayLengthSeconds: 840,
  sensitivity: 1,
  cameraDist: 5.9,
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function loadSave(): SaveData | null {
  const data = read(SAVE_KEY) as Partial<SaveData> | null
  if (!data || data.v !== 1) return null
  if (typeof data.day !== 'number' || typeof data.minutes !== 'number') return null
  if (!data.stats || typeof data.stats.stamina !== 'number') return null
  if (!data.pos || typeof data.pos.x !== 'number' || typeof data.pos.z !== 'number') return null

  return {
    v: 1,
    savedAt: typeof data.savedAt === 'number' ? data.savedAt : 0,
    year: typeof data.year === 'number' ? data.year : 1,
    day: data.day,
    minutes: data.minutes,
    stats: {
      stamina: Number(data.stats.stamina) || 0,
      hunger: Number(data.stats.hunger) || 0,
      thirst: Number(data.stats.thirst) || 0,
      mood: Number(data.stats.mood) || 0,
      money: Number(data.stats.money) || 0,
    },
    flags: data.flags && typeof data.flags === 'object' ? data.flags : {},
    deeds: Array.isArray(data.deeds) ? data.deeds.filter((d): d is string => typeof d === 'string') : [],
    pos: {
      x: data.pos.x,
      z: data.pos.z,
      facing: typeof data.pos.facing === 'number' ? data.pos.facing : Math.PI,
    },
  }
}

export function writeSave(data: SaveData): boolean {
  return write(SAVE_KEY, data)
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY)
  } catch {
    /* localStorage 被禁用时，没有存档也不影响玩 */
  }
}

export function hasSave(): boolean {
  return loadSave() !== null
}

export function loadSettings(): Settings {
  const raw = (read(SETTINGS_KEY) as Partial<Settings> | null) ?? {}
  return {
    volume: clamp(Number(raw.volume ?? DEFAULT_SETTINGS.volume), 0, 1),
    muted: raw.muted === true,
    dayLengthSeconds: DAY_LENGTH_OPTIONS.includes(
      raw.dayLengthSeconds as (typeof DAY_LENGTH_OPTIONS)[number],
    )
      ? (raw.dayLengthSeconds as number)
      : DEFAULT_SETTINGS.dayLengthSeconds,
    sensitivity: clamp(Number(raw.sensitivity ?? DEFAULT_SETTINGS.sensitivity), 0.5, 2),
    cameraDist: clamp(Number(raw.cameraDist ?? DEFAULT_SETTINGS.cameraDist), 2.6, 11),
  }
}

export function saveSettings(settings: Settings): void {
  write(SETTINGS_KEY, settings)
}
