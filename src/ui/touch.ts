/**
 * 触屏操作层。
 *
 * 桌面端完全不挂这套 DOM；手机上补一份和键盘等价的输入：
 * 左下摇杆走路（推满自动跑）、右半屏拖动转视角、右下角按钮互动/扔石头/跳、
 * 顶部一排小按钮开关地图、切视角、叫出暂停菜单。
 * 主循环读到的还是同一份 InputState，键盘逻辑一行没动。
 */

// ?touch 是给桌面浏览器调试触屏布局用的开关
export const isTouch =
  new URLSearchParams(location.search).has('touch') ||
  (typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    navigator.maxTouchPoints > 0)

export interface TouchHandlers {
  onLook: (dx: number, dy: number) => void
  onJump: () => void
  onInteract: () => void
  onThrow: () => void
  onToggleMap: () => void
  onToggleView: () => void
  onPause: () => void
}

const ROOT_ID = 'wafang-touch'
const STYLE_ID = 'wafang-touch-style'
/** 摇杆推杆半径（CSS 像素） */
const STICK_R = 42
/** 死区：手指抖动不该让角色挪步 */
const DEAD = 0.16

const CSS = `
#${ROOT_ID} {
  position: fixed; inset: 0; z-index: 22;
  display: none; touch-action: none;
  font-family: -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  -webkit-user-select: none; user-select: none;
  -webkit-tap-highlight-color: transparent;
}
#${ROOT_ID}.show { display: block; }
#${ROOT_ID} .tc-look { position: absolute; inset: 0; }
#${ROOT_ID} .tc-stick {
  position: absolute;
  left: calc(16px + env(safe-area-inset-left));
  bottom: calc(16px + env(safe-area-inset-bottom));
  width: 112px; height: 112px; border-radius: 50%;
  background: rgba(28, 24, 18, .32);
  border: 1px solid rgba(246, 238, 224, .14);
  box-shadow: inset 0 0 20px rgba(0, 0, 0, .26);
}
#${ROOT_ID} .tc-knob {
  position: absolute; left: 50%; top: 50%;
  width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
  background: rgba(246, 238, 224, .32);
  border: 1px solid rgba(246, 238, 224, .4);
  transition: transform .09s linear;
}
#${ROOT_ID} button {
  font-family: inherit; color: #f3ead9;
  background: rgba(28, 24, 18, .5);
  border: 1px solid rgba(246, 238, 224, .18);
  backdrop-filter: blur(2px); -webkit-backdrop-filter: blur(2px);
  touch-action: none; cursor: pointer; padding: 0;
}
#${ROOT_ID} button:active { background: rgba(246, 238, 224, .24); }
#${ROOT_ID} .tc-btn { position: absolute; border-radius: 50%; letter-spacing: .08em; }
#${ROOT_ID} .tc-act {
  right: calc(20px + env(safe-area-inset-right));
  bottom: calc(24px + env(safe-area-inset-bottom));
  width: 78px; height: 78px; font-size: 15px;
  transition: background .15s ease, border-color .15s ease, opacity .15s ease;
}
#${ROOT_ID} .tc-act.live {
  background: rgba(216, 184, 120, .3);
  border-color: rgba(216, 184, 120, .62);
}
#${ROOT_ID} .tc-jump {
  right: calc(106px + env(safe-area-inset-right));
  bottom: calc(80px + env(safe-area-inset-bottom));
  width: 58px; height: 58px; font-size: 13px;
}
#${ROOT_ID} .tc-throw {
  right: calc(18px + env(safe-area-inset-right));
  bottom: calc(118px + env(safe-area-inset-bottom));
  width: 52px; height: 52px; font-size: 12px;
}
#${ROOT_ID} .tc-top {
  position: absolute; left: 50%; transform: translateX(-50%);
  top: calc(8px + env(safe-area-inset-top));
  display: flex; gap: 6px;
}
#${ROOT_ID} .tc-top button {
  padding: 5px 8px; border-radius: 999px;
  font-size: 10.5px; letter-spacing: .1em;
}
`

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

export class TouchControls {
  /** 和键盘共用的一份移动意图：forward/right 取 -1~1 */
  readonly move = { forward: 0, right: 0, run: false }

  private readonly root: HTMLDivElement
  private readonly stick: HTMLDivElement
  private readonly knob: HTMLDivElement
  private readonly actBtn: HTMLButtonElement

  private enabled = false
  private stickId = -1
  private lookId = -1
  private lastX = 0
  private lastY = 0

  constructor(private readonly handlers: TouchHandlers) {
    ensureStyle()

    const div = (className: string) => {
      const el = document.createElement('div')
      el.className = className
      return el
    }
    const btn = (label: string, className: string, onClick: () => void) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.textContent = label
      el.tabIndex = -1
      if (className) el.className = className
      // pointerdown 比 click 快一截，手指压下去就有反应
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      })
      return el
    }

    this.root = document.createElement('div')
    this.root.id = ROOT_ID

    const look = div('tc-look')
    this.stick = div('tc-stick')
    this.knob = div('tc-knob')
    this.stick.appendChild(this.knob)

    this.actBtn = btn('互动', 'tc-btn tc-act', handlers.onInteract)

    const top = div('tc-top')
    top.append(
      btn('地图', '', handlers.onToggleMap),
      btn('视角', '', handlers.onToggleView),
      btn('菜单', '', handlers.onPause),
    )

    this.root.append(
      look,
      this.stick,
      btn('跳', 'tc-btn tc-jump', handlers.onJump),
      btn('扔', 'tc-btn tc-throw', handlers.onThrow),
      this.actBtn,
      top,
    )
    document.body.appendChild(this.root)

    // ---- 摇杆：按下就接管，推杆超半径就贴着圆边
    this.stick.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      this.stick.setPointerCapture(e.pointerId)
      this.stickId = e.pointerId
      this.updateStick(e)
    })
    this.stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) this.updateStick(e)
    })
    const releaseStick = (e: PointerEvent) => {
      if (e.pointerId !== this.stickId) return
      this.stickId = -1
      this.resetStick()
    }
    this.stick.addEventListener('pointerup', releaseStick)
    this.stick.addEventListener('pointercancel', releaseStick)

    // ---- 右半屏拖动转视角，delta 交给主循环去乘灵敏度
    look.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      look.setPointerCapture(e.pointerId)
      this.lookId = e.pointerId
      this.lastX = e.clientX
      this.lastY = e.clientY
    })
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return
      const dx = e.clientX - this.lastX
      const dy = e.clientY - this.lastY
      this.lastX = e.clientX
      this.lastY = e.clientY
      if (dx !== 0 || dy !== 0) this.handlers.onLook(dx, dy)
    })
    const releaseLook = (e: PointerEvent) => {
      if (e.pointerId === this.lookId) this.lookId = -1
    }
    look.addEventListener('pointerup', releaseLook)
    look.addEventListener('pointercancel', releaseLook)
  }

  /** 标题页、菜单、对话、地图打开时收起来，免得挡住面板 */
  setVisible(on: boolean): void {
    if (!isTouch || on === this.enabled) return
    this.enabled = on
    this.root.classList.toggle('show', on)
    if (!on) this.resetStick()
  }

  /** 身前有能碰的东西时，互动键亮一下 */
  setPrompt(on: boolean): void {
    if (!isTouch) return
    this.actBtn.classList.toggle('live', on)
  }

  private updateStick(e: PointerEvent): void {
    const rect = this.stick.getBoundingClientRect()
    let dx = e.clientX - (rect.left + rect.width / 2)
    let dy = e.clientY - (rect.top + rect.height / 2)
    const len = Math.hypot(dx, dy)
    if (len > STICK_R) {
      dx = (dx / len) * STICK_R
      dy = (dy / len) * STICK_R
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`

    const nx = dx / STICK_R
    const ny = dy / STICK_R
    const mag = Math.min(1, Math.hypot(nx, ny))
    if (mag < DEAD) {
      this.resetStick()
      return
    }
    // 去掉死区后再归一，手指轻轻一推也有慢走的速度
    const k = (mag - DEAD) / (1 - DEAD) / mag
    this.move.right = nx * k
    this.move.forward = -ny * k
    this.move.run = mag > 0.86
  }

  private resetStick(): void {
    this.stickId = -1
    this.knob.style.transform = ''
    this.move.forward = 0
    this.move.right = 0
    this.move.run = false
  }
}
