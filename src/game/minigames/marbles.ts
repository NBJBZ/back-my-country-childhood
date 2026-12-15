/**
 * 打弹珠 —— 2D 覆盖层小游戏
 *
 * 为什么不做进 3D 场景：
 * 玻璃球要在 3D 里做真物理 + 把相机切到贴地视角，调试成本高，手感还容易飘。
 * 2D Canvas 一层半透明面板浮在画面上，正好就是「蹲在地上低头看」的视角，
 * 一个文件写完，改系数立刻见效。所以这里不 import three，也不碰 scene。
 *
 * 为什么碰撞自己算而不是引物理库：
 * 只有两颗等质量圆 + 一个圆形边界 + 一个坑，手写 20 行就够，
 * 还能随手调「弹性、摩擦、进坑容差」这些直接影响手感的地方。
 */

export interface MarblesResult {
  win: boolean
  /** 赢了几颗弹珠；负数表示输掉了几颗（约定：每赢/输一回合结算 stake 颗） */
  score: number
  /** 玩了几回合 */
  rounds: number
}

/** 阵营。turn 既表示「轮到谁弹」，也表示「这一杆是谁打的」，用来判定进坑算谁的 */
type Side = 'player' | 'ai'

/** aim=等人出手 / moving=球在滚 / settling=进了坑在放涟漪 / over=已分胜负 */
type Phase = 'aim' | 'moving' | 'settling' | 'over'

interface Vec {
  x: number
  y: number
}

interface Ball {
  pos: Vec
  /** 单位：逻辑像素 / 秒 */
  vel: Vec
  side: Side
}

interface Ripple {
  x: number
  y: number
  /** 已经活了多少秒；小于 0 表示还在「排队」，用来错开几圈涟漪 */
  t: number
  dur: number
}

const FONT = '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'

/**
 * 打开打弹珠小游戏，返回一个 Promise，玩完/退出后 resolve。
 * @param stake 赌注：每赢/输一回合算几颗弹珠（默认 1）
 */
export function playMarbles(stake = 1): Promise<MarblesResult> {
  return new Promise<MarblesResult>((resolve) => {
    // ---------------- 尺寸与物理常量 ----------------
    // 逻辑坐标固定 720×460：物理全部用逻辑像素算，DPR 只在画布尺寸和变换里处理
    const W = 720
    const H = 460
    const BALL_R = 14
    const FIELD_R = 188
    // 场地略微上移，给底部留一行提示文字的位置
    const CENTER: Vec = { x: W / 2, y: 250 }
    const PIT: Vec = { x: W / 2, y: 188 } // 中间偏上
    const PIT_R = 18
    /** 拉杆上限（逻辑像素），超过就按满力算，免得一拉就飞出屏幕 */
    const MAX_PULL = 130
    /** 满力初速度：按摩擦系数估下来大约能跑 1.7 个场地直径，够绕一圈 */
    const PLAYER_MAX_SPEED = 640
    /** 低于这个速度视为停住，否则球会在终点附近无限微抖 */
    const STOP_SPEED = 9
    /** 每帧细分数：640px/s 在 1/60 帧下位移约 11px，细分 6 次后单步不到 2px，不会穿模 */
    const SUBSTEPS = 6
    const BET = Number.isFinite(stake) && stake > 0 ? Math.round(stake) : 1

    // ---------------- DOM ----------------
    const dpr = Math.min(window.devicePixelRatio || 1, 2) // 3x 屏上没必要白烧一倍像素

    // 手机横屏时 720 宽塞不下，整块等比缩到可用空间里（指针坐标按 rect 换算，缩放后依然准）
    const fit = Math.min(1, (window.innerWidth - 20) / W, (window.innerHeight - 20) / H)

    const container = document.createElement('div')
    container.style.cssText = [
      'position:fixed',
      'left:50%',
      'top:50%',
      `transform:translate(-50%,-50%) scale(${fit.toFixed(3)})`,
      'z-index:9999',
      'background:rgba(24,20,16,0.82)',
      'border:1px solid rgba(240,230,210,0.18)',
      'border-radius:12px',
      'overflow:hidden',
      'box-shadow:0 18px 60px rgba(0,0,0,0.55)',
      'user-select:none',
      'touch-action:none', // 触摸拖杆时不要触发页面滚动
    ].join(';')

    const canvas = document.createElement('canvas')
    canvas.width = W * dpr
    canvas.height = H * dpr
    canvas.style.cssText = `display:block;width:${W}px;height:${H}px;cursor:crosshair`
    container.appendChild(canvas)
    document.body.appendChild(container)

    const maybeCtx = canvas.getContext('2d')
    if (!maybeCtx) {
      // 极端情况下拿不到 2d 上下文，直接当没玩，别把玩家卡在空面板里
      container.remove()
      resolve({ win: false, score: 0, rounds: 0 })
      return
    }
    // 显式标注一次：下面的绘制函数都在闭包里，交给 TS 自己收窄会丢类型
    const ctx: CanvasRenderingContext2D = maybeCtx

    // ---------------- 游戏状态 ----------------
    let phase: Phase = 'aim'
    let turn: Side = 'player'
    let rounds = 0
    let winsPlayer = 0
    let winsAi = 0
    /** 球离开画面/结束时的结果，走开按钮直接用它 */
    let matchResult: MarblesResult | null = null

    let drag: Vec | null = null // 当前拖拽点（逻辑坐标），null 表示没在拉
    let aiDelay = 0 // AI 出手前的停顿，让玩家看清球的位置
    let settleTimer = 0
    let shake = 0 // 0~1，震屏强度
    let clock = 0 // 用于呼吸光圈之类的脉动
    let sinking: Ball | null = null // 正在掉进坑里的球
    let sinkT = 0
    let toast = { text: '', t: 0, gold: true }
    let rafId = 0
    let lastFrame = performance.now()
    let settled = false

    const ripples: Ripple[] = []

    const playerBall: Ball = { pos: { x: CENTER.x, y: CENTER.y + 150 }, vel: { x: 0, y: 0 }, side: 'player' }
    const aiBall: Ball = { pos: { x: CENTER.x, y: CENTER.y - 130 }, vel: { x: 0, y: 0 }, side: 'ai' }
    const ballList: Ball[] = [playerBall, aiBall]

    // 泥土上的小颗粒：纯装饰，但少了它场地就像一张纯色饼
    const specks: { x: number; y: number; r: number; a: number }[] = []
    for (let i = 0; i < 80; i++) {
      const ang = Math.random() * Math.PI * 2
      const rad = Math.sqrt(Math.random()) * (FIELD_R - 10)
      specks.push({
        x: CENTER.x + Math.cos(ang) * rad,
        y: CENTER.y + Math.sin(ang) * rad,
        r: 0.7 + Math.random() * 1.9,
        a: 0.05 + Math.random() * 0.13,
      })
    }

    // ---------------- 球的摆位 ----------------
    /** 对手球随机落在场地上半部，避开坑和玩家球，免得开局就贴脸 */
    function spawnAi(): Vec {
      for (let i = 0; i < 40; i++) {
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.5
        const rad = 60 + Math.random() * 95
        const p = { x: CENTER.x + Math.cos(ang) * rad, y: CENTER.y + Math.sin(ang) * rad }
        if (Math.hypot(p.x - PIT.x, p.y - PIT.y) < PIT_R + BALL_R + 26) continue
        if (Math.hypot(p.x - playerBall.pos.x, p.y - playerBall.pos.y) < BALL_R * 6) continue
        return p
      }
      // 随机失败就退到固定点，保证一定有解
      return { x: CENTER.x - 70, y: CENTER.y - 110 }
    }

    function startRound(reset: boolean) {
      if (reset) {
        playerBall.pos = { x: CENTER.x, y: CENTER.y + 150 } // 底部中央
        playerBall.vel = { x: 0, y: 0 }
        const ai = spawnAi()
        aiBall.pos = { x: ai.x, y: ai.y }
        aiBall.vel = { x: 0, y: 0 }
        sinking = null
        sinkT = 0
      }
      turn = 'player'
      phase = 'aim'
      drag = null
      aiDelay = 0
      canvas.style.cursor = 'crosshair'
    }

    // ---------------- 物理 ----------------
    /**
     * 单步积分。
     * 摩擦写成「每秒衰减 1.5%」的指数形式（0.985^dt*60），这样 60Hz 和 144Hz 手感一样，
     * 换成每帧乘常数就会在高刷屏上滑得离谱。
     */
    function stepBalls(h: number) {
      const damp = Math.pow(0.985, h * 60)
      for (const b of ballList) {
        b.vel.x *= damp
        b.vel.y *= damp
        b.pos.x += b.vel.x * h
        b.pos.y += b.vel.y * h
      }

      // 圆形边界：先推回边界内侧，再把法向速度按 0.7 反弹（=损失 30% 能量）
      for (const b of ballList) {
        const dx = b.pos.x - CENTER.x
        const dy = b.pos.y - CENTER.y
        const d = Math.hypot(dx, dy)
        const limit = FIELD_R - BALL_R
        if (d > limit && d > 0.0001) {
          const nx = dx / d
          const ny = dy / d
          b.pos.x = CENTER.x + nx * limit
          b.pos.y = CENTER.y + ny * limit
          const vn = b.vel.x * nx + b.vel.y * ny
          if (vn > 0) {
            // v_n_new = v_n - 1.7*v_n = -0.7*v_n
            b.vel.x -= 1.7 * vn * nx
            b.vel.y -= 1.7 * vn * ny
          }
        }
      }

      collide(playerBall, aiBall)
    }

    /** 等质量圆的正碰：法向分量互换（带 0.95 恢复系数），切向不动 */
    function collide(a: Ball, b: Ball) {
      const dx = b.pos.x - a.pos.x
      const dy = b.pos.y - a.pos.y
      let d = Math.hypot(dx, dy)
      const minD = BALL_R * 2
      if (d >= minD) return

      // 完全重合时给一个固定方向拆开，否则法线是 0/0 会得到 NaN，球就永久消失了
      let nx = 1
      let ny = 0
      if (d > 0.0001) {
        nx = dx / d
        ny = dy / d
      } else {
        d = 0.0001
      }

      // 先把重叠量各推一半，防止两球黏在一起反复触发碰撞
      const push = (minD - d) * 0.5
      a.pos.x -= nx * push
      a.pos.y -= ny * push
      b.pos.x += nx * push
      b.pos.y += ny * push

      const relVn = (b.vel.x - a.vel.x) * nx + (b.vel.y - a.vel.y) * ny
      if (relVn >= 0) return // 已经在分开，别再加动量

      const e = 0.95
      const j = (-(1 + e) * relVn) / 2 // 等质量的冲量系数
      a.vel.x -= j * nx
      a.vel.y -= j * ny
      b.vel.x += j * nx
      b.vel.y += j * ny
    }

    /** 进坑判定：坑比球略大，用「球心到坑心 < 坑半径」就当作掉进去了，手感比严格几何宽容 */
    function findPotted(): Ball | null {
      for (const b of ballList) {
        if (Math.hypot(b.pos.x - PIT.x, b.pos.y - PIT.y) < PIT_R) return b
      }
      return null
    }

    function simulate(dt: number) {
      const h = dt / SUBSTEPS
      for (let s = 0; s < SUBSTEPS; s++) {
        stepBalls(h)
        const potted = findPotted()
        if (potted) {
          onPot(potted)
          return
        }
      }
      let allStopped = true
      for (const b of ballList) {
        if (Math.hypot(b.vel.x, b.vel.y) >= STOP_SPEED) {
          allStopped = false
          break
        }
      }
      if (allStopped) {
        for (const b of ballList) {
          b.vel.x = 0
          b.vel.y = 0
        }
        onShotSettled()
      }
    }

    // ---------------- 出手 ----------------
    function shootPlayer() {
      if (!drag) return
      const dx = drag.x - playerBall.pos.x
      const dy = drag.y - playerBall.pos.y
      const len = Math.hypot(dx, dy)
      if (len < 8) {
        drag = null // 只是点了一下，不算出手
        return
      }
      const clamped = Math.min(len, MAX_PULL)
      const power = (clamped / MAX_PULL) * PLAYER_MAX_SPEED
      // 弹弓式：往反方向弹出去
      playerBall.vel.x = (-dx / len) * power
      playerBall.vel.y = (-dy / len) * power
      drag = null
      phase = 'moving'
      canvas.style.cursor = 'default'
    }

    function aiShoot() {
      const from = aiBall.pos
      const to = playerBall.pos
      const base = Math.atan2(to.y - from.y, to.x - from.x)
      // ±8°：打不准，但方向明确，玩家能预判
      const angle = base + (Math.random() * 2 - 1) * (8 * Math.PI) / 180
      const speed = 430 + Math.random() * 110
      aiBall.vel.x = Math.cos(angle) * speed
      aiBall.vel.y = Math.sin(angle) * speed
      phase = 'moving'
    }

    // ---------------- 回合结算 ----------------
    function onPot(b: Ball) {
      const winner: Side = turn // 谁打的这一杆，坑里的球就算谁的
      b.pos.x = PIT.x
      b.pos.y = PIT.y
      b.vel.x = 0
      b.vel.y = 0
      sinking = b
      sinkT = 0

      if (winner === 'player') winsPlayer++
      else winsAi++
      rounds++

      ripples.push({ x: PIT.x, y: PIT.y, t: 0, dur: 0.9 })
      ripples.push({ x: PIT.x, y: PIT.y, t: -0.16, dur: 0.9 })
      shake = 1
      toast = {
        text: winner === 'player' ? `赢了 ${BET} 颗` : `输了 ${BET} 颗`,
        t: 1.9,
        gold: winner === 'player',
      }
      phase = 'settling'
      settleTimer = 1.15
      drag = null
      canvas.style.cursor = 'default'
    }

    function onShotSettled() {
      if (turn === 'player') {
        turn = 'ai'
        phase = 'aim'
        aiDelay = 0.75
        canvas.style.cursor = 'default'
        toast = { text: '没进，轮到他了', t: 1.4, gold: false }
      } else {
        // 两边都没进：这一回合算白打，球留在原地继续（真实弹珠就是这样，位置是最值钱的）
        rounds++
        turn = 'player'
        phase = 'aim'
        canvas.style.cursor = 'crosshair'
        toast = { text: '俩人都没进', t: 1.4, gold: false }
      }
    }

    function afterRound() {
      if (winsPlayer >= 2 || winsAi >= 2) {
        endMatch()
        return
      }
      startRound(true) // 进了坑就重摆，否则场上少一颗球没法玩
    }

    // ---------------- 结束界面（DOM，方便点击） ----------------
    let resultPanel: HTMLDivElement | null = null

    function endMatch() {
      phase = 'over'
      drag = null
      canvas.style.cursor = 'default'
      const won = winsPlayer > winsAi
      const score = won ? BET * winsPlayer : -BET * winsAi
      matchResult = { win: won, score, rounds }
      showResultPanel(won, score)
    }

    function showResultPanel(won: boolean, score: number) {
      if (resultPanel) resultPanel.remove()

      const panel = document.createElement('div')
      panel.style.cssText = [
        'position:absolute',
        'inset:0',
        'display:flex',
        'flex-direction:column',
        'align-items:center',
        'justify-content:center',
        'gap:10px',
        'background:radial-gradient(circle at 50% 45%, rgba(0,0,0,0.35), rgba(12,10,8,0.72))',
        `font-family:${FONT}`,
        'color:#f0e6d2',
        'text-align:center',
      ].join(';')

      const title = document.createElement('div')
      title.textContent = won ? '赢了' : '输了'
      title.style.cssText = 'font-size:30px;font-weight:600;letter-spacing:6px'

      const sub = document.createElement('div')
      sub.textContent = won ? `你收走了 ${score} 颗弹珠` : `数出去 ${Math.abs(score)} 颗弹珠`
      sub.style.cssText = 'font-size:13px;opacity:0.68;letter-spacing:1px'

      const detail = document.createElement('div')
      detail.textContent = `你 ${winsPlayer} : ${winsAi} 他　打了 ${rounds} 回合`
      detail.style.cssText = 'font-size:12px;opacity:0.45;margin-bottom:6px'

      const row = document.createElement('div')
      row.style.cssText = 'display:flex;gap:14px;margin-top:4px'

      const makeBtn = (label: string, onClick: () => void) => {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.textContent = label
        btn.style.cssText = [
          'padding:8px 20px',
          'font-size:14px',
          `font-family:${FONT}`,
          'color:#f0e6d2',
          'background:rgba(240,230,210,0.10)',
          'border:1px solid rgba(240,230,210,0.28)',
          'border-radius:8px',
          'cursor:pointer',
          'letter-spacing:2px',
        ].join(';')
        btn.addEventListener('click', onClick)
        return btn
      }

      const again = makeBtn('再来一局', () => {
        panel.style.display = 'none'
        winsPlayer = 0
        winsAi = 0
        rounds = 0
        matchResult = null
        toast = { text: '', t: 0, gold: true }
        ripples.length = 0
        startRound(true)
      })

      const leave = makeBtn('走开', () => {
        // 已经分胜负时走开，也要把结果带走；没打完就走（Esc）才算什么都没赌成
        finish(matchResult ?? { win: false, score: 0, rounds })
      })

      row.appendChild(again)
      row.appendChild(leave)
      panel.appendChild(title)
      panel.appendChild(sub)
      panel.appendChild(detail)
      panel.appendChild(row)
      container.appendChild(panel)
      resultPanel = panel
    }

    // ---------------- 绘制 ----------------
    function drawField() {
      const g = ctx.createRadialGradient(CENTER.x, CENTER.y - 50, 30, CENTER.x, CENTER.y, FIELD_R)
      g.addColorStop(0, '#8a7355')
      g.addColorStop(0.62, '#7d684c')
      g.addColorStop(1, '#6f5b42')
      ctx.beginPath()
      ctx.arc(CENTER.x, CENTER.y, FIELD_R, 0, Math.PI * 2)
      ctx.fillStyle = g
      ctx.fill()

      for (const s of specks) {
        ctx.beginPath()
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(58, 44, 30, ${s.a})`
        ctx.fill()
      }

      ctx.beginPath()
      ctx.arc(CENTER.x, CENTER.y, FIELD_R, 0, Math.PI * 2)
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(46, 36, 26, 0.5)'
      ctx.stroke()
    }

    function drawPit() {
      const g = ctx.createRadialGradient(PIT.x, PIT.y - 5, 2, PIT.x, PIT.y, PIT_R)
      g.addColorStop(0, '#2a2118')
      g.addColorStop(0.7, '#15110d')
      g.addColorStop(1, '#0b0806')
      ctx.beginPath()
      ctx.arc(PIT.x, PIT.y, PIT_R, 0, Math.PI * 2)
      ctx.fillStyle = g
      ctx.fill()

      // 坑口上沿的一点反光，让它看起来是个洞而不是一块黑饼
      ctx.beginPath()
      ctx.arc(PIT.x, PIT.y, PIT_R - 1, Math.PI * 1.05, Math.PI * 1.95)
      ctx.lineWidth = 2
      ctx.strokeStyle = 'rgba(214, 190, 150, 0.28)'
      ctx.stroke()
    }

    function drawRipples() {
      for (const r of ripples) {
        if (r.t < 0) continue
        const p = r.t / r.dur
        const radius = PIT_R + p * 52
        ctx.beginPath()
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2)
        ctx.lineWidth = 3 * (1 - p)
        ctx.strokeStyle = `rgba(240, 196, 104, ${(1 - p) * 0.85})`
        ctx.stroke()
      }
    }

    function drawBall(b: Ball, scale = 1, alpha = 1) {
      const r = BALL_R * scale
      // 落地阴影：稍微往右下偏，给一点「球是浮在泥地上」的体积感
      ctx.beginPath()
      ctx.ellipse(b.pos.x + 1, b.pos.y + r * 0.72, r * 0.82, r * 0.3, 0, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(0, 0, 0, ${0.28 * alpha})`
      ctx.fill()

      ctx.save()
      ctx.globalAlpha = alpha
      const g = ctx.createRadialGradient(
        b.pos.x - r * 0.32,
        b.pos.y - r * 0.38,
        r * 0.12,
        b.pos.x,
        b.pos.y,
        r,
      )
      if (b.side === 'player') {
        g.addColorStop(0, '#a8d8f0')
        g.addColorStop(0.55, '#5c9dc4')
        g.addColorStop(1, '#2a6b9c')
      } else {
        g.addColorStop(0, '#f0d08a')
        g.addColorStop(0.55, '#c08f42')
        g.addColorStop(1, '#8a5a1c')
      }
      ctx.beginPath()
      ctx.arc(b.pos.x, b.pos.y, r, 0, Math.PI * 2)
      ctx.fillStyle = g
      ctx.fill()

      // 左上角的高光点，玻璃球的灵魂
      ctx.beginPath()
      ctx.arc(b.pos.x - r * 0.34, b.pos.y - r * 0.4, r * 0.24, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(b.pos.x + r * 0.3, b.pos.y + r * 0.34, r * 0.1, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
      ctx.fill()
      ctx.restore()
    }

    function drawBalls() {
      for (const b of ballList) {
        if (b === sinking) continue
        drawBall(b)
      }
      if (sinking) {
        // 掉坑动画：缩到坑底、淡出
        const t = Math.min(sinkT, 1)
        drawBall({ pos: { x: PIT.x, y: PIT.y + t * 6 }, vel: { x: 0, y: 0 }, side: sinking.side }, 1 - 0.6 * t, 1 - t * 0.9)
      }
    }

    /** 轮到自己时球外面有一圈细微的呼吸光环，提示「按住我」 */
    function drawTurnHint() {
      if (phase !== 'aim' || turn !== 'player') return
      const pulse = 0.5 + 0.5 * Math.sin(clock * 2.6)
      ctx.beginPath()
      ctx.arc(playerBall.pos.x, playerBall.pos.y, BALL_R + 5 + pulse * 3, 0, Math.PI * 2)
      ctx.lineWidth = 1.5
      ctx.strokeStyle = `rgba(168, 216, 240, ${0.18 + pulse * 0.2})`
      ctx.stroke()
    }

    function drawAim() {
      if (phase !== 'aim' || turn !== 'player' || !drag) return
      const dx = drag.x - playerBall.pos.x
      const dy = drag.y - playerBall.pos.y
      const len = Math.hypot(dx, dy)
      if (len < 1) return
      const clamped = Math.min(len, MAX_PULL)
      const nx = dx / len
      const ny = dy / len
      const power = clamped / MAX_PULL

      // 手指方向：虚线
      ctx.save()
      ctx.setLineDash([5, 7])
      ctx.lineWidth = 1.5
      ctx.strokeStyle = 'rgba(245, 238, 222, 0.45)'
      ctx.beginPath()
      ctx.moveTo(playerBall.pos.x, playerBall.pos.y)
      ctx.lineTo(playerBall.pos.x + nx * clamped, playerBall.pos.y + ny * clamped)
      ctx.stroke()
      ctx.restore()

      // 出手方向：实线，越拉越亮
      const ex = playerBall.pos.x - nx * clamped
      const ey = playerBall.pos.y - ny * clamped
      ctx.beginPath()
      ctx.moveTo(playerBall.pos.x, playerBall.pos.y)
      ctx.lineTo(ex, ey)
      ctx.lineWidth = 2
      ctx.strokeStyle = `rgba(240, 210, 150, ${0.3 + power * 0.55})`
      ctx.stroke()

      ctx.beginPath()
      ctx.arc(ex, ey, 3.5, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(240, 210, 150, ${0.35 + power * 0.5})`
      ctx.fill()

      // 拉杆地上一圈力度环，比数字直接
      ctx.beginPath()
      ctx.arc(playerBall.pos.x, playerBall.pos.y, BALL_R + 6, 0, Math.PI * 2)
      ctx.lineWidth = 2
      ctx.strokeStyle = `rgba(20, 16, 12, ${0.15 + power * 0.35})`
      ctx.stroke()
    }

    function drawHud() {
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `600 17px ${FONT}`
      ctx.fillStyle = 'rgba(240, 230, 210, 0.92)'
      ctx.fillText(`你 ${winsPlayer} : ${winsAi} 他`, W / 2, 28)

      ctx.textAlign = 'right'
      ctx.font = `500 12px ${FONT}`
      ctx.fillStyle = 'rgba(240, 230, 210, 0.42)'
      ctx.fillText(`赌 ${BET} 颗`, W - 18, 28)

      ctx.textAlign = 'left'
      // 回合号：settling 时 rounds 已经加过了，显示正在打的那一回合就行
      const roundNo = phase === 'settling' || phase === 'over' ? Math.max(1, rounds) : rounds + 1
      ctx.fillText(`第 ${roundNo} 回合`, 18, 28)

      // 底部提示：随状态换文案
      let hint = ''
      if (phase === 'aim' && turn === 'player') hint = '按住自己的球往后拉，松手弹出去'
      else if (phase === 'aim' && turn === 'ai') hint = '他正在瞄……'
      else if (phase === 'moving') hint = '滚动中'
      ctx.textAlign = 'center'
      ctx.font = `400 12.5px ${FONT}`
      ctx.fillStyle = 'rgba(240, 230, 210, 0.5)'
      if (hint) ctx.fillText(hint, W / 2, H - 16)
    }

    function drawToast() {
      if (toast.t <= 0 || !toast.text) return
      const fade = Math.min(1, toast.t / 0.35)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `600 15px ${FONT}`
      ctx.fillStyle = toast.gold
        ? `rgba(240, 200, 110, ${0.9 * fade})`
        : `rgba(230, 222, 208, ${0.6 * fade})`
      ctx.fillText(toast.text, W / 2, CENTER.y + 96)
    }

    function render() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)

      ctx.save()
      if (shake > 0) {
        // 震屏：位移很小，大了会晕，只需要「坑里确实响了一下」的感觉
        const amt = shake * 3.5
        ctx.translate((Math.random() - 0.5) * amt, (Math.random() - 0.5) * amt)
      }
      drawField()
      drawPit()
      drawRipples()
      drawAim()
      drawTurnHint()
      drawBalls()
      ctx.restore()

      drawHud()
      drawToast()
    }

    // ---------------- 主循环 ----------------
    function update(dt: number) {
      clock += dt
      if (shake > 0) shake = Math.max(0, shake - dt * 2.6)
      if (toast.t > 0) toast.t = Math.max(0, toast.t - dt)
      if (sinking) sinkT = Math.min(1, sinkT + dt * 2.2)
      for (let i = ripples.length - 1; i >= 0; i--) {
        ripples[i].t += dt
        if (ripples[i].t >= ripples[i].dur) ripples.splice(i, 1)
      }

      if (phase === 'aim' && turn === 'ai') {
        aiDelay -= dt
        if (aiDelay <= 0) aiShoot()
        return
      }
      if (phase === 'moving') {
        simulate(dt)
        return
      }
      if (phase === 'settling') {
        settleTimer -= dt
        if (settleTimer <= 0) afterRound()
      }
    }

    function frame(now: number) {
      // 切标签页回来时 dt 会很大，钳到 1/30 秒，否则球会瞬移穿墙
      const dt = Math.min((now - lastFrame) / 1000, 1 / 30)
      lastFrame = now
      update(dt)
      render()
      rafId = requestAnimationFrame(frame)
    }

    // ---------------- 输入 ----------------
    function toCanvas(e: PointerEvent): Vec {
      const rect = canvas.getBoundingClientRect()
      // 画布内部被 dpr 放大过，CSS 尺寸也可能是响应式缩放，这里统一换回 720×460 逻辑坐标
      return {
        x: (e.clientX - rect.left) * (W / rect.width),
        y: (e.clientY - rect.top) * (H / rect.height),
      }
    }

    function onPointerDown(e: PointerEvent) {
      // 只有「轮到自己 + 处于瞄准阶段」才接拖拽；球在滚的时候乱点不许出手
      if (phase !== 'aim' || turn !== 'player') return
      e.preventDefault()
      drag = toCanvas(e)
    }

    function onPointerMove(e: PointerEvent) {
      if (!drag) return
      drag = toCanvas(e)
    }

    function onPointerUp() {
      if (!drag) return
      shootPlayer()
    }

    function onPointerLeave() {
      // 拖到面板外面就当作放弃这一杆，免得手指出去还在拉
      drag = null
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (phase === 'over') finish(matchResult ?? { win: false, score: 0, rounds })
      // Esc 中途退出：算输，但不扣弹珠
      else finish({ win: false, score: 0, rounds })
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerleave', onPointerLeave)
    // pointerup 挂在 window 上：松手那一刻指针可能已经滑出画布，挂在 canvas 上会漏事件
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('keydown', onKeyDown)

    // ---------------- 收尾 ----------------
    function cleanup() {
      cancelAnimationFrame(rafId)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('keydown', onKeyDown)
      container.remove()
    }

    function finish(result: MarblesResult) {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }

    startRound(true)
    rafId = requestAnimationFrame(frame)
  })
}
