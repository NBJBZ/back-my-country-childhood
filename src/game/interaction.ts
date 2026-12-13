/**
 * 交互系统。
 *
 * 核心想法：交互物不是任务点，是「能碰的东西」。
 * 走近就出现一个朴素的动作提示（"喝一口"、"坐一会儿"），按 E 就做。
 * 没有感叹号、没有描边、没有导航线。
 *
 * 用距离判定而不是射线：这个游戏的交互都很近身，距离判定更宽容，
 * 玩家不用精确对准，走过去就行。
 */
import * as THREE from 'three'

export interface Interactable {
  id: string
  position: THREE.Vector3
  /** 交互半径，默认 1.7 米 */
  radius?: number
  /**
   * 当前可以做什么。返回 null 表示现在不能互动（比如水缸空了）。
   * 每帧会被调用，所以别在里面做重活。
   */
  label: () => string | null
  /** 触发交互 */
  onInteract: () => void
}

export class InteractionSystem {
  private items: Interactable[] = []
  private current: Interactable | null = null
  private currentLabel: string | null = null

  add(item: Interactable) {
    this.items.push(item)
    return item
  }

  addAll(items: Interactable[]) {
    for (const i of items) this.items.push(i)
  }

  /** 每帧调用：找出最近的可交互目标 */
  update(playerPos: THREE.Vector3) {
    let best: Interactable | null = null
    let bestLabel: string | null = null
    let bestDist = Infinity

    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]
      const r = it.radius ?? 1.7
      const d = it.position.distanceTo(playerPos)
      if (d > r || d >= bestDist) continue
      const label = it.label()
      if (label === null) continue
      best = it
      bestLabel = label
      bestDist = d
    }

    this.current = best
    this.currentLabel = bestLabel
    return best
  }

  get label() {
    return this.currentLabel
  }

  get active() {
    return this.current !== null
  }

  /** 按键触发。返回是否真的有东西被触发 */
  interact(): boolean {
    if (!this.current) return false
    this.current.onInteract()
    return true
  }
}
