/**
 * 玩家状态。
 *
 * 这些数值不是生存压力，是「回家的理由」：渴了要回去喝水，回去就会看见
 * 奶奶在灶台前，就会听见她说一句话。所以它们衰减得慢，惩罚也软。
 */

const clamp = (v: number, a = 0, b = 100) => (v < a ? a : v > b ? b : v)

export interface StatsSnapshot {
  stamina: number
  hunger: number
  thirst: number
  mood: number
  money: number
}

export class GameState {
  stamina = 100
  /** 越高越饿 */
  hunger = 28
  /** 越高越渴 */
  thirst = 22
  /** 越高越高兴 */
  mood = 72
  money = 0

  /** 今天走了多少步，用来算「今日小结」 */
  distanceWalked = 0
  /** 今天做过的事，用来生成一句话的总结 */
  deeds: string[] = []

  /** 跨天的零碎记录：爷爷见了几回、有没有答应过什么事 */
  flags: Record<string, number> = {}

  reset() {
    this.stamina = 100
    this.hunger = 28
    this.thirst = 22
    this.mood = 72
    this.money = 0
    this.distanceWalked = 0
    this.deeds = []
    this.flags = {}
  }

  restore(stats: StatsSnapshot, flags: Record<string, number>, deeds: string[]) {
    this.stamina = clamp(stats.stamina)
    this.hunger = clamp(stats.hunger)
    this.thirst = clamp(stats.thirst)
    this.mood = clamp(stats.mood)
    this.money = Math.max(0, stats.money)
    this.flags = { ...flags }
    this.deeds = [...deeds]
    this.distanceWalked = 0
  }

  getFlag(key: string): number {
    return this.flags[key] ?? 0
  }

  setFlag(key: string, value: number) {
    this.flags[key] = value
  }

  update(dtReal: number, gameHours: number) {
    // 饥饿与口渴随游戏时间缓慢上涨
    this.hunger = clamp(this.hunger + gameHours * 4.2)
    this.thirst = clamp(this.thirst + gameHours * 5.0)

    // 心情缓慢回落，做过开心的事会顶上去
    this.mood = clamp(this.mood - gameHours * 1.2)

    // 饿/渴到极端会掉体力，但很慢，不会死
    if (this.hunger > 88) this.stamina = clamp(this.stamina - dtReal * 0.9)
    if (this.thirst > 88) this.stamina = clamp(this.stamina - dtReal * 1.1)

    this.distanceWalked += dtReal
    void dtReal
  }

  /** 跑跳干活消耗体力 */
  spendStamina(v: number) {
    this.stamina = clamp(this.stamina - v)
  }

  eat(v: number) {
    this.hunger = clamp(this.hunger - v)
    this.stamina = clamp(this.stamina + v * 0.35)
    this.mood = clamp(this.mood + 3)
  }

  drink(v: number) {
    this.thirst = clamp(this.thirst - v)
  }

  rest(v: number) {
    this.stamina = clamp(this.stamina + v)
  }

  addMood(v: number) {
    this.mood = clamp(this.mood + v)
  }

  addMoney(v: number) {
    this.money = Math.max(0, this.money + v)
  }

  note(text: string) {
    if (!this.deeds.includes(text)) this.deeds.push(text)
  }

  resetDay() {
    this.distanceWalked = 0
    this.deeds = []
  }

  snapshot(): StatsSnapshot {
    return {
      stamina: this.stamina,
      hunger: this.hunger,
      thirst: this.thirst,
      mood: this.mood,
      money: this.money,
    }
  }
}
