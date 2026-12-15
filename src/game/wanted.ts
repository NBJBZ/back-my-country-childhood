/**
 * 村里的风声。
 *
 * 核心不是「警察」，是「被大人看见」：
 * 干了坏事只涨 chaos，真正让星星亮起来的是有没有大人目击。
 * 被追的时候钻进柴火垛、玉米地、学校或屋里，熬十几秒就能把热度熬掉。
 */
const THRESHOLD = [0, 20, 45, 75] as const

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

export interface WantedDeps {
  say: (text: string, ms?: number) => void
}

export class WantedSystem {
  chaos = 0
  level = 0

  /** 上一帧有没有大人看着 */
  private seen = false
  /** 没被看见持续了多久 */
  private calm = 0

  constructor(private readonly deps: WantedDeps) {}

  get chasing(): boolean {
    return this.level >= 2
  }

  /** 星星文本，给 HUD 用 */
  get stars(): string {
    return '★'.repeat(this.level) + '☆'.repeat(3 - this.level)
  }

  /** 干了一件坏事。amount 一般 8~40 */
  report(amount: number): void {
    this.chaos = clamp(this.chaos + amount, 0, 100)
    if (!this.seen) return
    this.calm = 0
    this.syncLevel()
  }

  update(dt: number, witnessed: boolean, hidden: boolean): void {
    this.seen = witnessed

    if (witnessed) {
      this.calm = 0
    } else {
      this.calm += dt
      // 躲起来掉得快，只是跑远了掉得慢
      if (this.calm > (hidden ? 2 : 6)) {
        this.chaos = clamp(this.chaos - (hidden ? 11 : 2.2) * dt, 0, 100)
      }
    }

    // 星星往下掉要等一会儿，别刚拐过墙角就全没了
    if (!witnessed && this.calm < 8 && this.level > this.levelOf(this.chaos)) return
    this.syncLevel()
  }

  /** 被抓：热度清零，星星灭掉 */
  clear(): void {
    this.chaos = 0
    this.level = 0
    this.calm = 0
    this.seen = false
  }

  private levelOf(v: number): number {
    if (v >= THRESHOLD[3]) return 3
    if (v >= THRESHOLD[2]) return 2
    if (v >= THRESHOLD[1]) return 1
    return 0
  }

  private syncLevel(): void {
    const next = this.levelOf(this.chaos)
    if (next === this.level) return

    // 往上只跟着 chaos 走；往下要等 calm，上面已经挡过了
    this.level = next
    if (next === 0) this.deps.say('风声过去了。', 2200)
    else if (next === 1) this.deps.say('有人看见你了。', 2400)
    else if (next === 2) this.deps.say('二大爷抄起笤帚追过来了。往柴火垛、玉米地里钻。', 3400)
    else this.deps.say('半个村的人都出来了。快找地方躲。', 3400)
  }
}
