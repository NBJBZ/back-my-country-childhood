/**
 * 地上能捡的东西。
 *
 * 位置是手摆的（不是随机撒），保证主街、学校、场院、水坑几条动线上
 * 走几步就能看见一个，而不是要在草里翻。
 * 每天重新长一遍，存档不记，读档后按当前天重建。
 */
import * as THREE from 'three'
import { InteractionSystem } from './interaction'
import { Inventory, type ItemId } from './inventory'
import { GameState } from './state'
import { GameClock } from './time'
import { seasonOfDay } from './calendar'

type PickKind = 'stone' | 'stick' | 'marble' | 'wheat'

interface Spot {
  x: number
  z: number
  kind: PickKind
}

const SPOTS: Spot[] = [
  // 院子
  { x: 2.8, z: 8.6, kind: 'stone' },
  { x: -5.2, z: 8.1, kind: 'stick' },
  { x: 8.6, z: 2.3, kind: 'stone' },
  { x: -1.4, z: 7.2, kind: 'marble' },
  // 主街
  { x: 2.4, z: 20, kind: 'stone' },
  { x: -2.6, z: 32, kind: 'stick' },
  { x: 2.6, z: 46, kind: 'stone' },
  { x: -2.2, z: 70, kind: 'stone' },
  { x: 3.2, z: 88, kind: 'stick' },
  // 巷子
  { x: -12, z: 26, kind: 'stone' },
  { x: 14, z: 58, kind: 'stick' },
  { x: -30, z: 58, kind: 'stone' },
  // 学校门口
  { x: 66, z: -2, kind: 'stone' },
  { x: 75, z: -2, kind: 'stick' },
  // 场院
  { x: 68, z: 44, kind: 'stone' },
  { x: 78, z: 42, kind: 'wheat' },
  // 水坑边
  { x: -52, z: 58, kind: 'stone' },
  { x: -70, z: 56, kind: 'stick' },
  // 田边 / 村口
  { x: 96, z: 22, kind: 'wheat' },
  { x: 6, z: 94, kind: 'stone' },
]

const NAMES: Record<PickKind, string> = {
  stone: '石头',
  stick: '树枝',
  marble: '弹珠',
  wheat: '麦穗',
}

export class PickupField {
  readonly group = new THREE.Group()

  private nodes: {
    kind: PickKind
    mesh: THREE.Mesh
    taken: boolean
    pos: THREE.Vector3
    baseY: number
  }[] = []

  private lastDay: number

  constructor(
    interaction: InteractionSystem,
    private readonly inventory: Inventory,
    private readonly state: GameState,
    private readonly clock: GameClock,
  ) {
    this.group.name = 'pickups'
    this.lastDay = clock.day

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x8d8778,
      roughness: 0.95,
      emissive: 0x1a1712,
      emissiveIntensity: 0.35,
    })
    const stickMat = new THREE.MeshStandardMaterial({
      color: 0x6b4a2e,
      roughness: 0.94,
      emissive: 0x1d140c,
      emissiveIntensity: 0.3,
    })
    const marbleMat = new THREE.MeshStandardMaterial({
      color: 0xd9e6ea,
      roughness: 0.25,
      metalness: 0.15,
      emissive: 0x30393a,
      emissiveIntensity: 0.5,
    })
    const wheatMat = new THREE.MeshStandardMaterial({
      color: 0xc9ad5c,
      roughness: 0.9,
      emissive: 0x2a2312,
      emissiveIntensity: 0.35,
    })

    const geoms = {
      stone: new THREE.IcosahedronGeometry(0.11, 0),
      stick: new THREE.CylinderGeometry(0.025, 0.035, 0.5, 5),
      marble: new THREE.SphereGeometry(0.07, 12, 10),
      wheat: new THREE.ConeGeometry(0.09, 0.34, 6),
    }
    const mats = { stone: stoneMat, stick: stickMat, marble: marbleMat, wheat: wheatMat }

    for (const spot of SPOTS) {
      const mesh = new THREE.Mesh(geoms[spot.kind], mats[spot.kind])
      if (spot.kind === 'stick') mesh.rotation.z = Math.PI / 2 - 0.2
      mesh.castShadow = true
      mesh.position.set(spot.x, 0.1, spot.z)
      mesh.visible = spot.kind !== 'wheat' || seasonOfDay(this.clock.day) === 'summer'
      this.group.add(mesh)

      const node = {
        kind: spot.kind,
        mesh,
        taken: false,
        pos: new THREE.Vector3(spot.x, 0.4, spot.z),
        baseY: 0.1,
      }
      this.nodes.push(node)

      interaction.add({
        id: `pick-${spot.x}-${spot.z}`,
        position: node.pos,
        radius: 1.3,
        label: () => {
          if (node.taken) return null
          if (node.kind === 'wheat' && seasonOfDay(this.clock.day) !== 'summer') return null
          return `捡起${NAMES[node.kind]}`
        },
        onInteract: () => {
          if (node.taken) return
          if (node.kind === 'wheat' && seasonOfDay(this.clock.day) !== 'summer') return
          const got = this.inventory.add(node.kind as ItemId)
          if (got <= 0) {
            this.state.note('兜里满了')
            return
          }
          node.taken = true
          node.mesh.visible = false
          this.state.note(`捡了${NAMES[node.kind]}`)
          this.state.addMood(1)
        },
      })
    }
  }

  /** 换天重长 */
  respawn(): void {
    for (const n of this.nodes) {
      n.taken = false
      n.mesh.visible = n.kind !== 'wheat' || seasonOfDay(this.clock.day) === 'summer'
    }
  }

  update(dt: number): void {
    if (this.clock.day !== this.lastDay) {
      this.lastDay = this.clock.day
      this.respawn()
    }

    // 轻微上下浮，远远看一眼就知道能捡
    for (const n of this.nodes) {
      if (n.taken) continue
      n.mesh.position.y = n.baseY + Math.sin(performance.now() * 0.002 + n.pos.x) * 0.015
    }
    void dt
  }
}
