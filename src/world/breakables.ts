/**
 * 能砸的东西。
 *
 * 都是村里本来就该有的小物件：腌菜坛、小卖部门口的汽水瓶、学校窗玻璃、
 * 地里的西瓜。砸完只留碎片和一句旁白，不生成新任务——捣蛋本身就是玩法。
 * 碎没碎记在 state.flags（broken:<id>），读档不会复原。
 */
import * as THREE from 'three'
import { InteractionSystem } from '../game/interaction'
import { GameState } from '../game/state'
import { GameClock } from '../game/time'
import { seasonOfDay } from '../game/calendar'
import { sfx } from '../audio'

export type BreakKind = 'jar' | 'bottle' | 'window' | 'melon'

export interface BreakHooks {
  /** 涨多少风声 */
  report: (chaos: number) => void
  say: (text: string, ms?: number) => void
}

interface Target {
  id: string
  kind: BreakKind
  /** 扔石头的命中点 */
  point: THREE.Vector3
  /** 交互提示的位置，贴地 */
  interact: THREE.Vector3
  radius: number
  group: THREE.Group
  broken: boolean
  shards: number
}

interface Debris {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  spin: THREE.Vector3
  life: number
}

const LABEL: Record<BreakKind, string> = {
  jar: '砸碎腌菜坛',
  bottle: '踢碎汽水瓶',
  window: '砸玻璃',
  melon: '偷个西瓜',
}

const CHAOS: Record<BreakKind, number> = {
  jar: 14,
  bottle: 8,
  window: 24,
  melon: 10,
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Breakables {
  readonly group = new THREE.Group()

  private targets: Target[] = []
  private debris: Debris[] = []
  private rnd = mulberry32(0x9e3779b9)

  private readonly shardMat = new THREE.MeshStandardMaterial({ color: 0xb9b2a2, roughness: 0.8 })
  private readonly glassMat = new THREE.MeshStandardMaterial({
    color: 0x9fb7bd,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.75,
  })
  private readonly clayMat = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.95 })
  private readonly bottleMat = new THREE.MeshStandardMaterial({
    color: 0x4d6b4f,
    roughness: 0.22,
    metalness: 0.05,
    transparent: true,
    opacity: 0.8,
  })
  private readonly melonMat = new THREE.MeshStandardMaterial({ color: 0x3f6b35, roughness: 0.7 })
  private readonly woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 })

  constructor(
    interaction: InteractionSystem,
    private readonly state: GameState,
    private readonly clock: GameClock,
    private readonly hooks: BreakHooks,
  ) {
    this.group.name = 'breakables'
    this.build()

    for (const t of this.targets) {
      interaction.add({
        id: `break-${t.id}`,
        position: t.interact,
        radius: t.radius,
        label: () => {
          if (t.broken) return null
          if (t.kind === 'melon' && seasonOfDay(this.clock.day) !== 'summer') return null
          return LABEL[t.kind]
        },
        onInteract: () => this.breakTarget(t),
      })
    }

    this.sync()
  }

  // ------------------------------------------------------------ 造型

  private build(): void {
    const add = (
      id: string,
      kind: BreakKind,
      x: number,
      z: number,
      y: number,
      radius: number,
      make: (g: THREE.Group) => void,
    ) => {
      const g = new THREE.Group()
      g.name = `break-${id}`
      g.position.set(x, y, z)
      make(g)
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true
          o.receiveShadow = true
        }
      })
      this.group.add(g)
      this.targets.push({
        id,
        kind,
        point: new THREE.Vector3(x, y + 0.5, z),
        interact: new THREE.Vector3(x, 0.5, z),
        radius,
        group: g,
        broken: false,
        shards: kind === 'window' ? 9 : kind === 'bottle' ? 5 : 7,
      })
    }

    // 腌菜坛：门口两只，一深一浅
    const jar = (g: THREE.Group, r: number) => {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.24, 0.62, 14), this.clayMat)
      body.position.y = 0.31
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 6, 14), this.clayMat)
      lip.rotation.x = Math.PI / 2
      lip.position.y = 0.63
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 14), this.clayMat)
      lid.position.y = 0.67
      g.add(body, lip, lid)
      g.scale.setScalar(r)
    }
    add('jar-a', 'jar', 3.5, 9.6, 0, 1.4, (g) => jar(g, 1))
    add('jar-b', 'jar', -3.9, 10.1, 0, 1.4, (g) => jar(g, 0.85))

    // 小卖部门口：三个空汽水瓶，踢一脚就倒
    const bottle = (g: THREE.Group) => {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.24, 10), this.bottleMat)
      body.position.y = 0.12
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, 0.14, 8), this.bottleMat)
      neck.position.y = 0.31
      g.add(body, neck)
    }
    add('bottle-a', 'bottle', 14.6, 62.4, 0, 1.1, bottle)
    add('bottle-b', 'bottle', 14.8, 63.2, 0, 1.1, bottle)
    add('bottle-c', 'bottle', 14.5, 64.1, 0, 1.1, bottle)

    // 学校南墙的一扇窗
    add('window-school', 'window', 62, -3.04, 1.45, 1.8, (g) => {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.0, 0.04), this.glassMat)
      g.add(glass)
      const fTop = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.1), this.woodMat)
      fTop.position.y = 0.56
      const fBottom = fTop.clone()
      fBottom.position.y = -0.56
      const fL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.1), this.woodMat)
      fL.position.x = -0.71
      const fR = fL.clone()
      fR.position.x = 0.71
      g.add(fTop, fBottom, fL, fR)
    })

    // 地里一个西瓜，只有夏天有
    add('melon-field', 'melon', 104, 18, 0, 1.7, (g) => {
      const melon = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), this.melonMat)
      melon.scale.set(1.2, 0.9, 1)
      melon.position.y = 0.24
      const vine = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 5, 16), new THREE.MeshStandardMaterial({ color: 0x53703a }))
      vine.rotation.x = Math.PI / 2
      vine.position.y = 0.04
      g.add(melon, vine)
    })
  }

  // ------------------------------------------------------------ 砸

  /** 扔石头砸中判定：命中就碎，返回是否碎了 */
  hit(point: THREE.Vector3): boolean {
    for (const t of this.targets) {
      if (t.broken) continue
      if (t.kind === 'melon' && seasonOfDay(this.clock.day) !== 'summer') continue
      const dx = t.point.x - point.x
      const dz = t.point.z - point.z
      const dy = t.point.y - point.y
      if (dx * dx + dz * dz < 0.85 * 0.85 && Math.abs(dy) < 1.2) {
        this.breakTarget(t)
        return true
      }
    }
    return false
  }

  private breakTarget(t: Target): void {
    if (t.broken) return
    t.broken = true
    this.state.setFlag(`broken:${t.id}`, 1)
    t.group.visible = false

    sfx.clink()
    if (t.kind === 'window') sfx.rustle()
    this.spawnDebris(t)
    this.hooks.report(CHAOS[t.kind])

    const s = this.state
    s.spendStamina(2)
    if (t.kind === 'jar') {
      s.addMood(-1)
      s.note('砸了腌菜坛')
      this.hooks.say('坛子碎了，一股酸萝卜味。脚底下全是釉片。', 3000)
    } else if (t.kind === 'bottle') {
      s.addMood(2)
      s.note('踢碎了汽水瓶')
      this.hooks.say('“哐当”一声，玻璃碴子滚到路中间。', 2800)
    } else if (t.kind === 'window') {
      s.addMood(3)
      s.note('砸了学校玻璃')
      this.hooks.say('整扇窗“哗啦”一下塌了。操场那头有人回头。', 3400)
    } else {
      s.addMood(9)
      s.drink(26)
      s.eat(8)
      s.note('偷了个西瓜')
      this.hooks.say('瓜还没熟透，但是甜。蹲在瓜地里，用袖子擦了擦嘴。', 3600)
    }
  }

  private spawnDebris(t: Target): void {
    const geo = new THREE.TetrahedronGeometry(0.09, 0)
    for (let i = 0; i < t.shards; i++) {
      const mat =
        t.kind === 'window' ? this.glassMat : t.kind === 'melon' ? this.melonMat : this.shardMat
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.copy(t.group.position)
      mesh.position.y += t.kind === 'window' ? 0.1 : 0.25 + this.rnd() * 0.3
      mesh.scale.setScalar(0.6 + this.rnd() * 1.2)
      this.group.add(mesh)
      this.debris.push({
        mesh,
        vel: new THREE.Vector3((this.rnd() - 0.5) * 4.2, 2 + this.rnd() * 4, (this.rnd() - 0.5) * 4.2),
        spin: new THREE.Vector3(this.rnd() * 8, this.rnd() * 8, this.rnd() * 8),
        life: 2.4 + this.rnd(),
      })
    }
  }

  // ------------------------------------------------------------ 帧更新 / 读档

  update(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]
      d.life -= dt
      if (d.life <= 0) {
        this.group.remove(d.mesh)
        this.debris.splice(i, 1)
        continue
      }
      d.vel.y -= 9.8 * dt
      d.mesh.position.addScaledVector(d.vel, dt)
      if (d.mesh.position.y <= 0.04) {
        d.mesh.position.y = 0.04
        d.vel.set(d.vel.x * 0.6, 0, d.vel.z * 0.6)
      }
      d.mesh.rotation.x += d.spin.x * dt
      d.mesh.rotation.y += d.spin.y * dt
      d.mesh.rotation.z += d.spin.z * dt
    }
  }

  /** 读档/换季之后按 flags 恢复现场 */
  sync(): void {
    const summer = seasonOfDay(this.clock.day) === 'summer'
    for (const t of this.targets) {
      t.broken = this.state.getFlag(`broken:${t.id}`) === 1
      t.group.visible = !t.broken && (t.kind !== 'melon' || summer)
    }
  }
}
