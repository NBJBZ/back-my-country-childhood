/**
 * 兜里的东西。
 *
 * 不单独进存档结构：全部记在 GameState.flags 里（inv:<id>），
 * 这样读档/睡觉/重开都自动跟着走，不用给 SaveData 加字段。
 */
import type { GameState } from './state'

export type ItemId =
  | 'stone'
  | 'stick'
  | 'marble'
  | 'wheat'
  | 'salt'
  | 'ice'
  | 'candy'
  | 'kite'
  | 'slingshot'

export interface ItemDef {
  name: string
  /** 一个字，HUD 里用 */
  icon: string
  max: number
}

export const ITEMS: Record<ItemId, ItemDef> = {
  stone: { name: '石头', icon: '石', max: 20 },
  stick: { name: '树枝', icon: '枝', max: 10 },
  marble: { name: '弹珠', icon: '珠', max: 20 },
  wheat: { name: '麦穗', icon: '穗', max: 20 },
  salt: { name: '盐', icon: '盐', max: 5 },
  ice: { name: '冰棍', icon: '冰', max: 5 },
  candy: { name: '水果糖', icon: '糖', max: 5 },
  kite: { name: '风筝', icon: '筝', max: 1 },
  slingshot: { name: '弹弓', icon: '弓', max: 1 },
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

export class Inventory {
  constructor(private readonly state: GameState) {}

  private key(id: ItemId) {
    return `inv:${id}`
  }

  count(id: ItemId): number {
    return this.state.getFlag(this.key(id))
  }

  has(id: ItemId, n = 1): boolean {
    return this.count(id) >= n
  }

  /** 返回真正收进去的数量（兜里满了就是 0） */
  add(id: ItemId, n = 1): number {
    const before = this.count(id)
    const after = clamp(before + n, 0, ITEMS[id].max)
    this.state.setFlag(this.key(id), after)
    return after - before
  }

  remove(id: ItemId, n = 1): boolean {
    const c = this.count(id)
    if (c < n) return false
    this.state.setFlag(this.key(id), c - n)
    return true
  }

  /** 按固定顺序列出来，HUD 不会因为拿东西的顺序乱跳 */
  list(): { id: ItemId; n: number }[] {
    return (Object.keys(ITEMS) as ItemId[])
      .filter((id) => this.count(id) > 0)
      .map((id) => ({ id, n: this.count(id) }))
  }

  get canThrow(): boolean {
    return this.has('slingshot') && this.has('stone')
  }
}
