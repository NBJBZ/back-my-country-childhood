/**
 * 对话系统。
 *
 * 设计上只做三件事：一句一句出字、按键往下走、有选项时停下来等玩家挑。
 * 不做打字机音效、不做头像、不做渐变蒙版——这套 UI 要退到画面后面去，
 * 让玩家看的是院子里的人，不是看对话框。
 *
 * DOM 全部用 createElement 建，样式用一个 <style> 注入，
 * 就是不碰 index.html：对话是临时加的一层，不该在页面结构里留痕。
 *
 * 为什么打字机是自己按帧推进（而不是 setInterval）：
 * 游戏的 dt 是被钳制过的，切到后台再回来时 setInterval 会一口气吐半屏字；
 * 按帧推进则天然跟着游戏的节奏走，主循环停了，字也就停在那儿。
 */

export interface DialogueLine {
  speaker: string
  text: string
}

export interface DialogueChoice {
  text: string
  /** 选完跳到哪个节点。不写就结束对话 */
  next?: string
  /** 选完立刻发生的事：给个馒头、加一点心情、记一笔 */
  effect?: () => void
}

export interface DialogueNode {
  lines: DialogueLine[]
  /** 最后一句读完才出现 */
  choices?: DialogueChoice[]
  /** 没选项时，读完自动跳到这里；不写就结束 */
  next?: string
}

export interface DialogueScript {
  start: string
  nodes: Record<string, DialogueNode>
}

const STYLE_ID = 'wafang-dialogue-style'
const ROOT_ID = 'wafang-dialogue'
const VEIL_ID = 'wafang-veil'
/** 每个字的间隔（毫秒）。25ms ≈ 一句话读起来像人在说，而不是打印机 */
const TYPE_MS = 25

const CSS = `
#${VEIL_ID} {
  position: fixed; inset: 0; z-index: 29; display: none;
  background: transparent;
}
#${VEIL_ID}.show { display: block; }
#${ROOT_ID} {
  position: fixed; left: 50%; bottom: 26px;
  transform: translate(-50%, 14px);
  width: min(860px, calc(100vw - 44px));
  box-sizing: border-box;
  padding: 15px 22px 13px;
  background: rgba(23, 20, 16, .84);
  border: 1px solid rgba(217, 204, 180, .16);
  border-radius: 10px;
  color: #f3ead9;
  font-family: -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  opacity: 0; pointer-events: none;
  transition: opacity .18s ease, transform .18s ease;
  z-index: 30;
}
#${ROOT_ID}.show { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
#${ROOT_ID} .wd-speaker {
  font-size: 12px; letter-spacing: .2em; color: #d8b878; margin-bottom: 7px;
}
#${ROOT_ID} .wd-text {
  font-size: 15px; line-height: 1.8; min-height: 54px;
  white-space: pre-wrap; word-break: break-word;
}
#${ROOT_ID} .wd-choices {
  display: none; margin-top: 10px; flex-direction: column; gap: 6px;
}
#${ROOT_ID} .wd-choices.show { display: flex; }
#${ROOT_ID} .wd-choice {
  display: flex; gap: 10px; align-items: baseline;
  padding: 6px 10px;
  border: 1px solid rgba(217, 204, 180, .1); border-radius: 6px;
  font-size: 14px; line-height: 1.55; color: #e9dfcc;
  cursor: pointer;
  transition: background .15s ease, border-color .15s ease;
}
#${ROOT_ID} .wd-choice:hover {
  background: rgba(217, 204, 180, .07); border-color: rgba(217, 204, 180, .28);
}
#${ROOT_ID} .wd-num {
  color: #d8b878; opacity: .85; font-variant-numeric: tabular-nums;
}
#${ROOT_ID} .wd-hint {
  margin-top: 8px; min-height: 14px;
  font-size: 11px; letter-spacing: .14em; text-align: right; opacity: .38;
}
/* 说话时把 HUD 和「点击开始」让出去，画面只留对话和院子 */
body.wafang-dialogue-open #hud,
body.wafang-dialogue-open #money,
body.wafang-dialogue-open #hint { opacity: 0 !important; }
`

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

export class DialogueUI {
  private readonly root: HTMLDivElement
  private readonly veil: HTMLDivElement
  private readonly speakerEl: HTMLDivElement
  private readonly textEl: HTMLDivElement
  private readonly choicesEl: HTMLDivElement
  private readonly hintEl: HTMLDivElement

  private script: DialogueScript | null = null
  private node: DialogueNode | null = null
  private lineIdx = 0
  private revealed = 0
  private typing = false
  private choicesVisible = false
  private pendingChoices: DialogueChoice[] = []

  /** 开对话那一瞬间的按键不能拿来推进，否则按 E 说话的同一个 E 会立刻翻页 */
  private openedAt = 0
  private lastTick = 0
  private onEnd: (() => void) | null = null

  private readonly onKeyDown: (e: KeyboardEvent) => void

  constructor() {
    ensureStyle()

    this.veil = document.createElement('div')
    this.veil.id = VEIL_ID

    this.root = document.createElement('div')
    this.root.id = ROOT_ID

    this.speakerEl = document.createElement('div')
    this.speakerEl.className = 'wd-speaker'

    this.textEl = document.createElement('div')
    this.textEl.className = 'wd-text'

    this.choicesEl = document.createElement('div')
    this.choicesEl.className = 'wd-choices'

    this.hintEl = document.createElement('div')
    this.hintEl.className = 'wd-hint'

    this.root.append(this.speakerEl, this.textEl, this.choicesEl, this.hintEl)
    // 先铺遮罩再盖对话框：遮罩顺手把画布的点击和指针锁一起挡在门外
    document.body.append(this.veil, this.root)

    this.veil.addEventListener('pointerdown', () => this.advance())
    this.root.addEventListener('pointerdown', (e) => {
      const target = e.target instanceof HTMLElement ? e.target : null
      if (target?.closest('.wd-choice')) return
      this.advance()
    })

    this.onKeyDown = (e: KeyboardEvent) => {
      if (!this.node) return
      switch (e.code) {
        case 'KeyE':
        case 'Space':
        case 'Enter':
          e.preventDefault()
          // 别让同一个按键再落到主循环的输入上（空格会变成跳）
          e.stopPropagation()
          this.advance()
          break
        case 'Digit1':
        case 'Numpad1':
          this.choose(0)
          break
        case 'Digit2':
        case 'Numpad2':
          this.choose(1)
          break
        default:
          break
      }
    }
    // capture：抢在主循环的 keydown 之前处理，避免「按 E 说话」又触发一次交互
    window.addEventListener('keydown', this.onKeyDown, true)
  }

  get isOpen(): boolean {
    return this.node !== null
  }

  /** 放一段对话。onEnd 在自然结束或主动关闭时都会调一次，给 NPC 收尾用 */
  play(script: DialogueScript, onEnd?: () => void): void {
    this.script = script
    this.onEnd = onEnd ?? null

    this.veil.classList.add('show')
    this.root.classList.add('show')
    document.body.classList.add('wafang-dialogue-open')

    this.openedAt = performance.now()
    this.lastTick = this.openedAt
    this.showNode(script.start)
  }

  /** 每帧调用。只负责把字吐出来，按键交给监听器 */
  update(): void {
    if (!this.node) return
    const now = performance.now()
    // 切后台回来 dt 会很难看，钳一下，别一帧吐出十行
    const dt = Math.min(0.1, (now - this.lastTick) / 1000)
    this.lastTick = now

    if (!this.typing) return
    const line = this.node.lines[this.lineIdx]
    this.revealed = Math.min(line.text.length, this.revealed + (dt * 1000) / TYPE_MS)
    this.paint(line.text.slice(0, Math.floor(this.revealed)))
    if (this.revealed >= line.text.length) this.finishLine()
  }

  close(): void {
    // 注意这里不能因为 node 为空就提前 return：脚本写错时 play() 会
    // 立刻调 close()，那时候 node 还是 null，但遮罩和 body class 已经加上了
    const wasOpen = this.node !== null
    this.node = null
    this.script = null
    this.typing = false
    this.choicesVisible = false
    this.pendingChoices = []
    this.textEl.textContent = ''
    this.choicesEl.textContent = ''
    this.choicesEl.classList.remove('show')
    this.hintEl.textContent = ''
    this.root.classList.remove('show')
    this.veil.classList.remove('show')
    document.body.classList.remove('wafang-dialogue-open')

    const cb = this.onEnd
    this.onEnd = null
    if (wasOpen) cb?.()
  }

  // -------------------------------------------------------------- 内部

  private showNode(id: string): void {
    const node = this.script?.nodes[id]
    // 节点写错不该把玩家锁在对话里：提醒一句，直接收场
    if (!node || node.lines.length === 0) {
      console.warn(`[dialogue] 找不到节点: ${id}`)
      this.close()
      return
    }
    this.node = node
    this.lineIdx = 0
    this.beginLine()
  }

  private beginLine(): void {
    const line = this.node?.lines[this.lineIdx]
    if (!line) return
    this.speakerEl.textContent = line.speaker
    this.textEl.textContent = ''
    this.revealed = 0
    this.typing = true
    this.choicesVisible = false
    this.pendingChoices = []
    this.choicesEl.textContent = ''
    this.choicesEl.classList.remove('show')
    this.hintEl.textContent = ''
    this.lastTick = performance.now()
  }

  private paint(text: string): void {
    this.textEl.textContent = text
  }

  private finishLine(): void {
    const node = this.node
    if (!node) return
    this.typing = false
    this.paint(node.lines[this.lineIdx].text)

    const last = this.lineIdx === node.lines.length - 1
    if (last && node.choices && node.choices.length > 0) this.showChoices(node.choices)
    else this.updateHint()
  }

  private showChoices(choices: DialogueChoice[]): void {
    this.pendingChoices = choices
    this.choicesVisible = true
    this.choicesEl.textContent = ''

    choices.forEach((choice, i) => {
      const row = document.createElement('div')
      row.className = 'wd-choice'
      row.setAttribute('role', 'button')

      const num = document.createElement('span')
      num.className = 'wd-num'
      num.textContent = `${i + 1}`

      const label = document.createElement('span')
      label.textContent = choice.text

      row.append(num, label)
      row.addEventListener('pointerdown', (e) => {
        e.stopPropagation()
        this.choose(i)
      })
      this.choicesEl.appendChild(row)
    })

    this.choicesEl.classList.add('show')
    this.updateHint()
  }

  private updateHint(): void {
    if (this.choicesVisible) {
      this.hintEl.textContent = '1 / 2 选择'
    } else if (this.typing) {
      this.hintEl.textContent = '空格 / E 跳过'
    } else {
      this.hintEl.textContent = '空格 / E 继续'
    }
  }

  private advance(): void {
    if (!this.node) return
    if (performance.now() - this.openedAt < 160) return
    if (this.typing) {
      this.revealAll()
      return
    }
    // 有选项时只能选，不能「继续」——不然选项就成摆设了
    if (this.choicesVisible) return

    const node = this.node
    if (this.lineIdx + 1 < node.lines.length) {
      this.lineIdx += 1
      this.beginLine()
      return
    }
    if (node.next) {
      this.showNode(node.next)
      return
    }
    this.close()
  }

  private revealAll(): void {
    const node = this.node
    if (!node) return
    const line = node.lines[this.lineIdx]
    this.revealed = line.text.length
    this.typing = false
    this.paint(line.text)
    const last = this.lineIdx === node.lines.length - 1
    if (last && node.choices && node.choices.length > 0) this.showChoices(node.choices)
    else this.updateHint()
  }

  private choose(index: number): void {
    if (!this.choicesVisible) return
    const choice = this.pendingChoices[index]
    if (!choice) return

    // 选项效果是游戏代码，抛异常不能把 UI 弄死，关掉对话、把错留给控制台
    try {
      choice.effect?.()
    } catch (err) {
      console.error('[dialogue] 选项效果出错', err)
    }

    this.choicesVisible = false
    this.pendingChoices = []
    this.choicesEl.classList.remove('show')
    this.choicesEl.textContent = ''

    if (choice.next) this.showNode(choice.next)
    else this.close()
  }
}

/**
 * 小工具：把一串台词摊平成节点能用的形状。
 * 写在导出里，是因为 NPC 那边要按时间段拼好几套台词，拼的时候能省一层嵌套。
 */
export function linesOf(speaker: string, ...texts: string[]): DialogueLine[] {
  return texts.map((text) => ({ speaker, text }))
}
