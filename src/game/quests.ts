/**
 * 任务链。
 *
 * 不做任务列表 UI 里的「接受/放弃」，也不做感叹号：
 * 事情都挂在人和东西上——跟谁说话、走到哪、干了什么，任务自己往前走。
 * 进度仍然落在 state.flags（q:<id>），跟背包一样不动存档结构。
 */
import type { GameState } from './state'
import type { Inventory } from './inventory'

export type QuestId = 'errand' | 'sling' | 'kite' | 'candy'

export interface QuestView {
  id: QuestId
  title: string
  objective: string
  /** 小地图/大地图上的目标点 */
  target: string
}

interface QuestMeta {
  title: string
  giver: string
}

const META: Record<QuestId, QuestMeta> = {
  errand: { title: '奶奶的差事', giver: '奶奶' },
  sling: { title: '爷爷的弹弓', giver: '爷爷' },
  kite: { title: '铁蛋的风筝', giver: '铁蛋' },
  candy: { title: '柜台上的冰棍', giver: '张婶' },
}

const WHEAT_NEED = 3

export class QuestLog {
  constructor(
    private readonly state: GameState,
    private readonly inv: Inventory,
  ) {}

  stage(id: QuestId): number {
    return this.state.getFlag(`q:${id}`)
  }

  private set(id: QuestId, n: number) {
    this.state.setFlag(`q:${id}`, n)
  }

  private wheat(): number {
    return this.state.getFlag('q:sling:wheat')
  }

  /** 左下角任务栏：只显示进行中的，最多三条 */
  views(): QuestView[] {
    const out: QuestView[] = []

    const e = this.stage('errand')
    if (e === 1) out.push({ id: 'errand', title: META.errand.title, objective: '去小卖部买一袋盐', target: 'shop' })
    else if (e === 2)
      out.push({ id: 'errand', title: META.errand.title, objective: '把盐带回家门口', target: 'home' })

    const s = this.stage('sling')
    if (s === 1)
      out.push({
        id: 'sling',
        title: META.sling.title,
        objective: `在场院拾麦穗（${Math.min(this.wheat(), WHEAT_NEED)}/${WHEAT_NEED}）`,
        target: 'yard',
      })
    else if (s === 2)
      out.push({ id: 'sling', title: META.sling.title, objective: '回去找爷爷', target: 'grandpa' })

    const k = this.stage('kite')
    if (k === 1) out.push({ id: 'kite', title: META.kite.title, objective: '上枣树够风筝', target: 'jujube' })
    else if (k === 2)
      out.push({ id: 'kite', title: META.kite.title, objective: '把风筝还给铁蛋', target: 'tiedan' })

    if (this.stage('candy') === 1)
      out.push({
        id: 'candy',
        title: META.candy.title,
        objective: '找张婶，冰棍在柜上',
        target: 'zhangshen',
      })

    return out.slice(0, 3)
  }

  /** 世界事件推进任务。返回要说的一句话，没变化就 null */
  notify(event: string): string | null {
    switch (event) {
      case 'salt-bought': {
        if (this.stage('errand') !== 1) return null
        this.set('errand', 2)
        this.state.note('买了盐')
        return '买了一袋盐，揣怀里，怕路上撒了。'
      }

      case 'salt-home': {
        if (this.stage('errand') !== 2) return null
        this.set('errand', 3)
        this.inv.remove('salt')
        this.state.addMoney(0.5)
        this.state.addMood(8)
        this.state.note('把盐带回了家')
        return '奶奶把盐收进罐子，摸了摸你的头，给了五毛钱。'
      }

      case 'wheat': {
        if (this.stage('sling') !== 1) return null
        const n = this.wheat() + 1
        this.state.setFlag('q:sling:wheat', n)
        if (n >= WHEAT_NEED) {
          this.set('sling', 2)
          this.state.note('拾够了麦穗')
          return '麦穗够一捆了。回去找爷爷。'
        }
        return `拾了一把麦穗（${n}/${WHEAT_NEED}）。`
      }

      case 'kite-down': {
        if (this.stage('kite') !== 1) return null
        this.set('kite', 2)
        this.inv.add('kite')
        this.state.note('够下了风筝')
        return '风筝够下来了，竹条有一根断了。'
      }

      case 'stolen': {
        if (this.stage('candy') !== 1) return null
        this.set('candy', 3)
        this.state.note('偷了冰棍')
        return '冰棍到手了。背后有人喊了一声你的小名。'
      }
    }
    return null
  }

  /** 跟人说话推进任务。返回要说的一句提示，没有就 null */
  talk(who: 'grandma' | 'grandpa' | 'tiedan' | 'zhangshen'): string | null {
    if (who === 'grandma') {
      if (this.stage('errand') === 0) {
        this.set('errand', 1)
        this.state.addMoney(0.5)
        return '奶奶：去小卖部买袋盐。拿着，五毛，剩下的自己买糖。'
      }
      if (this.stage('errand') === 2) return this.notify('salt-home')
      if (this.stage('errand') === 3 && this.stage('sling') === 0)
        return '奶奶：你爷爷在西屋，去问问他有啥活。'
      return null
    }

    if (who === 'grandpa') {
      if (this.stage('errand') === 3 && this.stage('sling') === 0) {
        this.set('sling', 1)
        return '爷爷：场院上麦穗多，去拾三回。回来我教你使弹弓。'
      }
      if (this.stage('sling') === 2) {
        this.set('sling', 3)
        this.inv.add('slingshot')
        this.inv.add('stone', 5)
        this.state.addMood(7)
        this.state.note('得了弹弓')
        return '爷爷把弹弓塞你手里：皮筋是旧的，别打人。'
      }
      return null
    }

    if (who === 'tiedan') {
      if (this.stage('kite') === 0) {
        this.set('kite', 1)
        return '铁蛋：我风筝挂枣树上了，你帮我够下来。'
      }
      if (this.stage('kite') === 2) {
        this.set('kite', 3)
        this.inv.remove('kite')
        this.inv.add('marble', 3)
        this.state.addMoney(0.1)
        this.state.addMood(6)
        this.state.note('还了风筝')
        return '铁蛋咧着嘴：给你三颗猫眼。'
      }
      return null
    }

    if (this.stage('candy') === 0) {
      this.set('candy', 1)
      return '张婶：冰棍在柜上，钱放铁盒里就行。'
    }
    return null
  }
}
