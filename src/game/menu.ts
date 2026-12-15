/**
 * 标题页 / ESC 暂停页 / 设置页。
 *
 * 和对话系统一样，DOM 全在运行时建、样式用 <style> 注入，不往 index.html 里堆结构。
 * 菜单只负责「显示什么、点了什么」，存档、音量、时间流速都通过回调交给主循环，
 * 这样菜单不持有游戏状态，改起来不会牵一发动全身。
 */
import type { Settings } from './save'
import { DAY_LENGTH_OPTIONS } from './save'
import { isTouch } from '../ui/touch'

export type MenuMode = 'hidden' | 'title' | 'pause' | 'settings'

export interface MenuActions {
  hasSave: () => boolean
  onStartNew: () => void
  onContinue: () => void
  onResume: () => void
  onSave: () => void
  onLoad: () => void
  onBackToTitle: () => void
  onSettings: (s: Settings) => void
}

const STYLE_ID = 'wafang-menu-style'
const ROOT_ID = 'wafang-menu'

const CSS = `
#${ROOT_ID} {
  position: fixed; inset: 0; z-index: 60;
  display: flex; align-items: center; justify-content: center;
  background:
    radial-gradient(ellipse 60% 55% at 50% 42%, rgba(36, 29, 21, .58), rgba(16, 13, 10, .94) 100%);
  backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
  color: #f1e7d5;
  font-family: -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  opacity: 0; pointer-events: none;
  transition: opacity .35s ease;
}
#${ROOT_ID}.show { opacity: 1; pointer-events: auto; }
#${ROOT_ID} .wm-panel {
  width: min(430px, calc(100vw - 48px));
  padding: 34px 36px 26px;
  box-sizing: border-box;
  text-align: center;
  transform: translateY(8px);
  transition: transform .35s ease;
}
#${ROOT_ID}.show .wm-panel { transform: translateY(0); }
#${ROOT_ID} .wm-brand {
  font-family: "Songti SC", "STSong", "SimSun", serif;
  font-size: 46px; letter-spacing: .42em; text-indent: .42em;
  font-weight: 400; color: #f5ecda;
  text-shadow: 0 2px 18px rgba(0, 0, 0, .65);
}
#${ROOT_ID} .wm-sub {
  margin-top: 10px; font-size: 11px; letter-spacing: .34em; text-indent: .34em;
  color: rgba(241, 231, 213, .48);
}
#${ROOT_ID} .wm-head {
  font-size: 20px; letter-spacing: .3em; text-indent: .3em;
  color: #f1e7d5; font-weight: 400;
}
#${ROOT_ID} .wm-sub2 {
  margin-top: 9px; font-size: 11px; letter-spacing: .16em;
  color: rgba(241, 231, 213, .44);
}
#${ROOT_ID} .wm-rule {
  width: 42px; height: 1px; margin: 20px auto;
  background: rgba(216, 184, 120, .38);
}
#${ROOT_ID} .wm-menu { display: flex; flex-direction: column; gap: 8px; margin-top: 26px; }
#${ROOT_ID} .wm-btn {
  position: relative;
  display: block; width: 100%;
  padding: 11px 16px; box-sizing: border-box;
  background: rgba(255, 255, 255, .012);
  border: 1px solid rgba(217, 204, 180, .15);
  border-radius: 7px;
  color: #e9dfcc; font-family: inherit; font-size: 13.5px;
  letter-spacing: .2em; text-indent: .2em;
  cursor: pointer;
  transition: background .16s ease, border-color .16s ease, color .16s ease;
}
#${ROOT_ID} .wm-btn:hover:not(:disabled) {
  background: rgba(217, 204, 180, .08);
  border-color: rgba(217, 204, 180, .42);
  color: #fbf3e3;
}
#${ROOT_ID} .wm-btn:disabled { opacity: .28; cursor: default; }
#${ROOT_ID} .wm-btn.danger { color: #d9a08f; border-color: rgba(196, 120, 100, .28); }
#${ROOT_ID} .wm-btn.danger:hover:not(:disabled) {
  background: rgba(196, 120, 100, .09); border-color: rgba(196, 120, 100, .55);
}
#${ROOT_ID} .wm-status {
  margin-top: 14px; min-height: 16px;
  font-size: 11px; letter-spacing: .16em; color: #d8b878;
  opacity: 0; transition: opacity .25s ease;
}
#${ROOT_ID} .wm-status.show { opacity: .9; }
#${ROOT_ID} .wm-foot {
  margin-top: 22px; font-size: 10px; line-height: 1.9; letter-spacing: .12em;
  color: rgba(241, 231, 213, .34);
}
#${ROOT_ID} .wm-rows { margin: 24px 0 6px; display: flex; flex-direction: column; gap: 3px; }
#${ROOT_ID} .wm-row {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
  padding: 11px 2px;
  border-bottom: 1px solid rgba(217, 204, 180, .07);
  font-size: 13px; letter-spacing: .1em; color: #e6dbc6;
  text-align: left;
}
#${ROOT_ID} .wm-row:last-child { border-bottom: 0; }
#${ROOT_ID} .wm-row .wm-label { opacity: .82; white-space: nowrap; }
#${ROOT_ID} .wm-row input[type="range"] {
  width: 132px; height: 2px; appearance: none; -webkit-appearance: none;
  background: rgba(217, 204, 180, .22); border-radius: 2px; outline: none;
}
#${ROOT_ID} .wm-row input[type="range"]::-webkit-slider-thumb {
  appearance: none; -webkit-appearance: none;
  width: 11px; height: 11px; border-radius: 50%;
  background: #d8b878; border: 0; cursor: pointer;
  box-shadow: 0 0 0 3px rgba(216, 184, 120, .14);
}
#${ROOT_ID} .wm-row input[type="range"]::-moz-range-thumb {
  width: 11px; height: 11px; border-radius: 50%;
  background: #d8b878; border: 0; cursor: pointer;
}
#${ROOT_ID} .wm-value {
  min-width: 44px; text-align: right;
  font-size: 11.5px; color: #d8b878; font-variant-numeric: tabular-nums;
}
#${ROOT_ID} .wm-seg { display: flex; gap: 4px; }
#${ROOT_ID} .wm-seg button {
  padding: 5px 9px; border-radius: 5px;
  background: transparent; border: 1px solid rgba(217, 204, 180, .14);
  color: rgba(233, 223, 204, .7); font-family: inherit; font-size: 11px;
  letter-spacing: .06em; cursor: pointer;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
#${ROOT_ID} .wm-seg button:hover { border-color: rgba(217, 204, 180, .4); }
#${ROOT_ID} .wm-seg button.on {
  background: rgba(216, 184, 120, .14);
  border-color: rgba(216, 184, 120, .5);
  color: #f3e6c9;
}
#${ROOT_ID} .wm-actions { margin-top: 24px; }
body.wafang-menu-open #hud,
body.wafang-menu-open #vitals,
body.wafang-menu-open #clock,
body.wafang-menu-open #money,
body.wafang-menu-open #act,
body.wafang-menu-open #hint,
body.wafang-menu-open #toast { opacity: 0 !important; }
`

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

export class GameMenu {
  private readonly root: HTMLDivElement
  private readonly panel: HTMLDivElement
  private readonly statusEl: HTMLDivElement

  private mode: MenuMode = 'hidden'
  private returnTo: 'title' | 'pause' = 'pause'
  private settings: Settings
  private subtitle = ''
  private statusTimer = 0

  constructor(
    private readonly actions: MenuActions,
    settings: Settings,
  ) {
    ensureStyle()

    this.settings = { ...settings }

    this.root = document.createElement('div')
    this.root.id = ROOT_ID

    this.panel = document.createElement('div')
    this.panel.className = 'wm-panel'

    this.statusEl = document.createElement('div')
    this.statusEl.className = 'wm-status'

    this.root.append(this.panel)
    document.body.appendChild(this.root)
  }

  get isOpen(): boolean {
    return this.mode !== 'hidden'
  }

  get current(): MenuMode {
    return this.mode
  }

  showTitle(): void {
    this.mode = 'title'
    this.returnTo = 'title'
    this.render()
    this.open()
  }

  showPause(subtitle = ''): void {
    this.mode = 'pause'
    this.returnTo = 'pause'
    this.subtitle = subtitle
    this.render()
    this.open()
  }

  showSettings(): void {
    this.mode = 'settings'
    this.render()
    this.open()
  }

  hide(): void {
    this.mode = 'hidden'
    this.root.classList.remove('show')
    document.body.classList.remove('wafang-menu-open')
    this.clearStatus()
  }

  /** 设置页的「返回」，回到进来时的那一页 */
  back(): void {
    if (this.mode !== 'settings') return
    if (this.returnTo === 'title') this.showTitle()
    else this.showPause(this.subtitle)
  }

  setSettings(settings: Settings): void {
    this.settings = { ...settings }
    if (this.mode === 'settings') this.render()
  }

  status(text: string): void {
    this.statusEl.textContent = text
    this.statusEl.classList.add('show')
    window.clearTimeout(this.statusTimer)
    this.statusTimer = window.setTimeout(() => this.statusEl.classList.remove('show'), 1800)
  }

  // -------------------------------------------------------------- 内部

  private open(): void {
    this.root.classList.add('show')
    document.body.classList.add('wafang-menu-open')
    this.clearStatus()
  }

  private clearStatus(): void {
    window.clearTimeout(this.statusTimer)
    this.statusEl.classList.remove('show')
    this.statusEl.textContent = ''
  }

  private make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (text !== undefined) el.textContent = text
    return el
  }

  private button(
    label: string,
    onClick: () => void,
    opts: { disabled?: boolean; danger?: boolean } = {},
  ): HTMLButtonElement {
    const btn = this.make('button', 'wm-btn', label)
    btn.disabled = opts.disabled === true
    if (opts.danger) btn.classList.add('danger')
    btn.addEventListener('click', onClick)
    return btn
  }

  private render(): void {
    this.panel.textContent = ''

    if (this.mode === 'title') this.renderTitle()
    else if (this.mode === 'pause') this.renderPause()
    else if (this.mode === 'settings') this.renderSettings()

    // 状态提示只建一次，每次换页重新挂到面板底部
    this.panel.appendChild(this.statusEl)
  }

  private renderTitle(): void {
    this.panel.append(
      this.make('div', 'wm-brand', '瓦房'),
      this.make('div', 'wm-sub', '一个男孩的一年'),
    )

    const menu = this.make('div', 'wm-menu')
    const has = this.actions.hasSave()

    menu.append(
      this.button('继续游戏', () => this.actions.onContinue(), { disabled: !has }),
      this.newGameButton('开始新游戏'),
      this.button('设置', () => this.showSettings()),
    )
    this.panel.append(this.make('div', 'wm-rule'), menu)

    this.panel.append(
      this.make(
        'div',
        'wm-foot',
        isTouch
          ? '左摇杆走 · 右边拖动看 · 按钮互动 · 顶部菜单'
          : 'WASD 走 · Shift 跑 · 空格 跳 · E 互动 · 滚轮 远近 · ESC 菜单',
      ),
    )
  }

  private renderPause(): void {
    this.panel.append(this.make('div', 'wm-head', '已停下'))
    if (this.subtitle) this.panel.append(this.make('div', 'wm-sub2', this.subtitle))

    const menu = this.make('div', 'wm-menu')
    menu.append(
      this.button('继续游戏', () => this.actions.onResume()),
      this.button('保存进度', () => this.actions.onSave()),
      this.button('读取存档', () => this.actions.onLoad(), { disabled: !this.actions.hasSave() }),
      this.button('设置', () => this.showSettings()),
      this.newGameButton('重新开始'),
      this.button('回到标题', () => this.actions.onBackToTitle()),
    )
    this.panel.append(this.make('div', 'wm-rule'), menu)
  }

  private newGameButton(label: string): HTMLButtonElement {
    const btn = this.button(label, () => {
      if (this.actions.hasSave() && btn.dataset.armed !== '1') {
        btn.dataset.armed = '1'
        btn.textContent = '再点一次：从头开始'
        btn.classList.add('danger')
        window.setTimeout(() => {
          if (!btn.isConnected) return
          delete btn.dataset.armed
          btn.textContent = label
          btn.classList.remove('danger')
        }, 2600)
        return
      }
      this.actions.onStartNew()
    })
    return btn
  }

  private renderSettings(): void {
    this.panel.append(this.make('div', 'wm-head', '设置'))

    const rows = this.make('div', 'wm-rows')

    rows.append(
      this.sliderRow('音量', Math.round(this.settings.volume * 100), 0, 100, 1, (v) => `${v}%`, (v) => {
        this.settings.volume = v / 100
        if (this.settings.muted && v > 0) this.settings.muted = false
        this.emitSettings()
      }),
      this.toggleRow('静音', this.settings.muted, (on) => {
        this.settings.muted = on
        this.emitSettings()
      }),
      // 全屏不进 Settings 存档：它是浏览器状态，不是游戏偏好
      this.toggleRow('全屏', document.fullscreenElement !== null, (on) => {
        if (on) document.documentElement.requestFullscreen?.().catch(() => {})
        else document.exitFullscreen?.().catch(() => {})
      }),
      this.segmentsRow(
        '一天时长',
        DAY_LENGTH_OPTIONS.map((s) => ({ label: `${Math.round(s / 60)} 分`, value: s })),
        this.settings.dayLengthSeconds,
        (v) => {
          this.settings.dayLengthSeconds = v
          this.emitSettings()
        },
      ),
      this.sliderRow(
        '鼠标灵敏度',
        Math.round(this.settings.sensitivity * 100),
        50,
        200,
        5,
        (v) => `${v}%`,
        (v) => {
          this.settings.sensitivity = v / 100
          this.emitSettings()
        },
      ),
    )

    this.panel.append(rows)

    const actions = this.make('div', 'wm-actions')
    actions.append(this.button('返回', () => this.back()))
    this.panel.append(actions)
    this.panel.append(this.make('div', 'wm-foot', 'ESC 返回 · 设置会自动保存'))
  }

  private emitSettings(): void {
    this.actions.onSettings({ ...this.settings })
  }

  private sliderRow(
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    format: (v: number) => string,
    onChange: (v: number) => void,
  ): HTMLDivElement {
    const row = this.make('div', 'wm-row')
    const name = this.make('span', 'wm-label', label)
    const input = this.make('input')
    input.type = 'range'
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    input.value = String(value)
    const valueEl = this.make('span', 'wm-value', format(value))

    input.addEventListener('input', () => {
      const v = Number(input.value)
      valueEl.textContent = format(v)
      onChange(v)
    })

    row.append(name, input, valueEl)
    return row
  }

  private toggleRow(label: string, on: boolean, onChange: (on: boolean) => void): HTMLDivElement {
    const row = this.make('div', 'wm-row')
    const name = this.make('span', 'wm-label', label)
    const btn = this.make('button', 'wm-btn', on ? '开' : '关')
    btn.style.width = 'auto'
    btn.style.padding = '5px 18px'
    btn.style.fontSize = '11px'
    btn.addEventListener('click', () => {
      const next = btn.textContent !== '开'
      btn.textContent = next ? '开' : '关'
      onChange(next)
    })
    row.append(name, btn)
    return row
  }

  private segmentsRow(
    label: string,
    options: { label: string; value: number }[],
    current: number,
    onChange: (v: number) => void,
  ): HTMLDivElement {
    const row = this.make('div', 'wm-row')
    const name = this.make('span', 'wm-label', label)
    const seg = this.make('div', 'wm-seg')

    for (const opt of options) {
      const btn = this.make('button', opt.value === current ? 'on' : '', opt.label)
      btn.addEventListener('click', () => {
        for (const child of Array.from(seg.children)) child.classList.remove('on')
        btn.classList.add('on')
        onChange(opt.value)
      })
      seg.appendChild(btn)
    }

    row.append(name, seg)
    return row
  }
}
