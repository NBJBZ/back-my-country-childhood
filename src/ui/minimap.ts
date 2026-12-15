/**
 * 小地图 + 大地图。
 *
 * 小地图固定北朝上，跟着玩家走；大地图一次画完整个村子，配任务栏。
 * 全部用 Canvas 2D 手画，不引额外依赖，也不加贴图——村子本来就是几何体，
 * 平面图反而比截一张 3D 顶视图更清楚。
 */
import { VILLAGE } from '../world/layout'
import type { QuestView } from '../game/quests'

export interface MapMark {
  x: number
  z: number
  kind: 'npc' | 'quest'
}

export interface MiniPlayer {
  x: number
  z: number
  facing: number
}

const COLORS = {
  paper: '#e9dfc6',
  paperEdge: '#c9b992',
  field: '#cfc394',
  fieldCorn: '#bdc08b',
  grove: '#a9ad86',
  water: '#93afb4',
  road: '#d5c6a4',
  house: '#c2ab8b',
  houseEdge: '#8d7658',
  home: '#d8c9a6',
  school: '#cbb995',
  text: '#5c4a33',
  npc: '#a8622f',
  quest: '#c8912c',
  player: '#2f3a3f',
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.PI - angle)
  ctx.beginPath()
  ctx.moveTo(0, -size)
  ctx.lineTo(size * 0.72, size * 0.78)
  ctx.lineTo(0, size * 0.34)
  ctx.lineTo(-size * 0.72, size * 0.78)
  ctx.closePath()
  ctx.fillStyle = COLORS.player
  ctx.fill()
  ctx.strokeStyle = 'rgba(250, 244, 230, .85)'
  ctx.lineWidth = 1.2
  ctx.stroke()
  ctx.restore()
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = 'rgba(58, 42, 24, .55)'
  ctx.lineWidth = 1
  ctx.stroke()
}

/** 把地图要素画在任意中心/比例的画布上，小地图和大地图共用 */
function drawFeatures(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cz: number,
  scale: number,
  w: number,
  h: number,
  labels: boolean,
) {
  const sx = (x: number) => (x - cx) * scale + w / 2
  const sz = (z: number) => (z - cz) * scale + h / 2

  // 田
  for (const f of VILLAGE.fields) {
    ctx.fillStyle = f.crop === 'wheat' ? COLORS.field : COLORS.fieldCorn
    ctx.fillRect(sx(f.x - f.w / 2), sz(f.z - f.d / 2), f.w * scale, f.d * scale)
  }

  // 杨树林
  ctx.fillStyle = COLORS.grove
  ctx.fillRect(
    sx(VILLAGE.grove.x - VILLAGE.grove.w / 2),
    sz(VILLAGE.grove.z - VILLAGE.grove.d / 2),
    VILLAGE.grove.w * scale,
    VILLAGE.grove.d * scale,
  )

  // 水坑
  ctx.beginPath()
  ctx.ellipse(sx(VILLAGE.pond.x), sz(VILLAGE.pond.z), VILLAGE.pond.rx * scale, VILLAGE.pond.rz * scale, 0, 0, Math.PI * 2)
  ctx.fillStyle = COLORS.water
  ctx.fill()

  // 公路
  ctx.fillStyle = '#9c9384'
  ctx.fillRect(sx(-180), sz(VILLAGE.highway.z - VILLAGE.highway.width / 2), 360 * scale, VILLAGE.highway.width * scale)

  // 主街 + 巷子
  ctx.fillStyle = COLORS.road
  ctx.fillRect(
    sx(VILLAGE.mainRoad.x - VILLAGE.mainRoad.width / 2),
    sz(VILLAGE.mainRoad.zStart),
    VILLAGE.mainRoad.width * scale,
    (VILLAGE.mainRoad.zEnd - VILLAGE.mainRoad.zStart) * scale,
  )
  for (const z of VILLAGE.lanes) {
    const south = z > 40
    ctx.fillRect(sx(south ? 13 - 53 : -66), sz(z - 1.5), (south ? 106 : 132) * scale, 3 * scale)
  }

  // 场院
  ctx.fillStyle = '#d2c19c'
  ctx.fillRect(
    sx(VILLAGE.yard.x - VILLAGE.yard.w / 2),
    sz(VILLAGE.yard.z - VILLAGE.yard.d / 2),
    VILLAGE.yard.w * scale,
    VILLAGE.yard.d * scale,
  )

  // 学校
  ctx.fillStyle = COLORS.school
  ctx.fillRect(
    sx(VILLAGE.school.x - VILLAGE.school.w / 2),
    sz(VILLAGE.school.z - VILLAGE.school.d / 2),
    VILLAGE.school.w * scale,
    VILLAGE.school.d * scale,
  )

  // 邻居家
  for (const h of VILLAGE.houses) {
    ctx.fillStyle = COLORS.house
    ctx.strokeStyle = COLORS.houseEdge
    ctx.lineWidth = Math.max(0.6, scale * 0.25)
    ctx.fillRect(sx(h.x - 6.5), sz(h.z - 7.5), 13 * scale, 15 * scale)
    ctx.strokeRect(sx(h.x - 6.5), sz(h.z - 7.5), 13 * scale, 15 * scale)
  }

  // 小卖部
  ctx.fillStyle = '#c9b28d'
  ctx.fillRect(
    sx(VILLAGE.shop.x - VILLAGE.shop.w / 2),
    sz(VILLAGE.shop.z - VILLAGE.shop.d / 2),
    VILLAGE.shop.w * scale,
    VILLAGE.shop.d * scale,
  )

  // 自己家：院子 + 房
  ctx.fillStyle = COLORS.home
  ctx.strokeStyle = '#7b6446'
  ctx.lineWidth = Math.max(1, scale * 0.5)
  const hx = sx(-VILLAGE.home.half)
  const hz = sz(-VILLAGE.home.half)
  ctx.fillRect(hx, hz, VILLAGE.home.half * 2 * scale, VILLAGE.home.half * 2 * scale)
  ctx.strokeRect(hx, hz, VILLAGE.home.half * 2 * scale, VILLAGE.home.half * 2 * scale)
  ctx.fillStyle = COLORS.houseEdge
  ctx.fillRect(sx(-5), sz(-8.5), 10 * scale, 5 * scale)

  // 村口大槐树
  ctx.beginPath()
  ctx.arc(sx(VILLAGE.tree.x), sz(VILLAGE.tree.z), Math.max(2.5, scale * 1.8), 0, Math.PI * 2)
  ctx.fillStyle = '#7d8c5c'
  ctx.fill()

  if (!labels) return

  const label = (text: string, x: number, z: number, color = COLORS.text) => {
    ctx.fillStyle = color
    ctx.font = '15px "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(text, sx(x), sz(z))
  }
  label('学校', VILLAGE.school.x, VILLAGE.school.z)
  label('场院', VILLAGE.yard.x, VILLAGE.yard.z)
  label('小卖部', VILLAGE.shop.x, VILLAGE.shop.z + 8)
  label('水坑', VILLAGE.pond.x, VILLAGE.pond.z)
  label('大槐树', VILLAGE.tree.x, VILLAGE.tree.z + 7)
  label('家', 0, 16)
  label('麦地', 130, 24)
  label('公路', -6, VILLAGE.highway.z - 4)
}

export class WorldMap {
  private readonly mini: HTMLCanvasElement
  private readonly miniCtx: CanvasRenderingContext2D
  private readonly big: HTMLCanvasElement
  private readonly bigCtx: CanvasRenderingContext2D
  private readonly overlay: HTMLElement
  private readonly side: HTMLElement
  private open = false

  constructor() {
    this.mini = document.getElementById('minimap') as HTMLCanvasElement
    this.big = document.getElementById('bigmap-canvas') as HTMLCanvasElement
    this.overlay = document.getElementById('bigmap')!
    this.side = document.getElementById('bigmap-side')!
    this.miniCtx = this.mini.getContext('2d')!
    this.bigCtx = this.big.getContext('2d')!
  }

  get isOpen(): boolean {
    return this.open
  }

  setOpen(v: boolean): void {
    this.open = v
    this.overlay.classList.toggle('show', v)
  }

  /** 玩家位置 + 人 + 任务点 + 星星，一次画完两张图 */
  draw(player: MiniPlayer, npcs: MapMark[], quests: MapMark[], wantedLevel: number, views: QuestView[]): void {
    this.drawMini(player, npcs, quests, wantedLevel)
    if (this.open) this.drawBig(player, npcs, quests, views)
  }

  private drawMini(
    player: MiniPlayer,
    npcs: MapMark[],
    quests: MapMark[],
    wantedLevel: number,
  ): void {
    const ctx = this.miniCtx
    const S = this.mini.width
    const w = S
    const h = S
    const scale = (S / 2 - 6) / 62
    const R = S / 2 - 3

    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, R, 0, Math.PI * 2)
    ctx.clip()

    ctx.fillStyle = COLORS.paper
    ctx.fillRect(0, 0, w, h)
    drawFeatures(ctx, player.x, player.z, scale, w, h, false)

    const sx = (x: number) => (x - player.x) * scale + w / 2
    const sz = (z: number) => (z - player.z) * scale + h / 2

    // 任务点：先画，压在人和房子上面
    for (const q of quests) {
      let x = sx(q.x)
      let z = sz(q.z)
      const dx = x - w / 2
      const dz = z - h / 2
      const d = Math.hypot(dx, dz)
      const max = R - 9
      if (d > max) {
        x = w / 2 + (dx / d) * max
        z = h / 2 + (dz / d) * max
      }
      diamond(ctx, x, z, 7, COLORS.quest)
    }

    for (const n of npcs) {
      const x = sx(n.x)
      const z = sz(n.z)
      if (Math.hypot(x - w / 2, z - h / 2) > R - 6) continue
      ctx.beginPath()
      ctx.arc(x, z, 3.2, 0, Math.PI * 2)
      ctx.fillStyle = COLORS.npc
      ctx.fill()
    }

    arrow(ctx, w / 2, h / 2, player.facing, 11)

    // 北
    ctx.fillStyle = 'rgba(70, 55, 36, .7)'
    ctx.font = '600 13px "PingFang SC", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('北', w / 2, 17)

    if (wantedLevel > 0) {
      ctx.strokeStyle = `rgba(176, 46, 30, ${0.45 + wantedLevel * 0.15})`
      ctx.lineWidth = 4 + wantedLevel
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, R - 3, 0, Math.PI * 2)
      ctx.stroke()
    }

    ctx.restore()

    // 外环
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, R, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(58, 44, 28, .55)'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, R - 4, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(247, 239, 225, .22)'
    ctx.lineWidth = 1
    ctx.stroke()
  }

  private drawBig(player: MiniPlayer, npcs: MapMark[], quests: MapMark[], views: QuestView[]): void {
    const ctx = this.bigCtx
    const S = this.big.width
    const scale = (S - 24) / 380
    const cx = 0
    const cz = 6

    ctx.clearRect(0, 0, S, S)
    ctx.fillStyle = '#efe5cc'
    ctx.fillRect(0, 0, S, S)
    drawFeatures(ctx, cx, cz, scale, S, S, true)

    const sx = (x: number) => (x - cx) * scale + S / 2
    const sz = (z: number) => (z - cz) * scale + S / 2

    for (const q of quests) diamond(ctx, sx(q.x), sz(q.z), 8, COLORS.quest)
    for (const n of npcs) {
      ctx.beginPath()
      ctx.arc(sx(n.x), sz(n.z), 4, 0, Math.PI * 2)
      ctx.fillStyle = COLORS.npc
      ctx.fill()
    }
    arrow(ctx, sx(player.x), sz(player.z), player.facing, 12)

    // 边上任务栏
    if (views.length === 0) {
      this.side.innerHTML = '<div class="bm-empty">现在没什么急事。<br>出去转转吧。</div>'
    } else {
      this.side.innerHTML = views
        .map(
          (v) =>
            `<div class="bm-quest"><b>${v.title}</b><span>${v.objective}</span></div>`,
        )
        .join('')
    }
  }
}
