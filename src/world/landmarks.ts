/**
 * 村子的几个地标：场院、小卖部、水坑、村口大槐树、机井房。
 *
 * 这些地方不是背景板，是玩法发生的地方：场院上打滚、水坑边打水漂、
 * 大槐树下坐着、小卖部买冰棍。所以每个都要有能站住脚的细节。
 */
import * as THREE from 'three'
import { Batcher, M, TR } from './build'
import { getMaterials } from './materials'
import { VILLAGE } from './layout'

export interface LandmarkCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

function mulberry32(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function buildLandmarks(): { group: THREE.Group; colliders: LandmarkCollider[] } {
  const root = new THREE.Group()
  root.name = 'landmarks'
  const b = new Batcher()
  const MAT = getMaterials()
  const colliders: LandmarkCollider[] = []
  const rand = mulberry32(20260613)

  // ---------------- 场院 ----------------
  {
    const { x, z, w, d } = VILLAGE.yard
    // 压实的空地
    const pad = new THREE.PlaneGeometry(w, d)
    pad.rotateX(-Math.PI / 2)
    const uv = pad.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 10, uv.getY(i) * 8)
    b.add(pad, MAT.path, M(x, 0.012, z))

    // 麦秸垛：圆台 + 锥顶，农村都是这么垛的
    const spots: [number, number][] = [
      [x - w / 2 + 4, z - d / 2 + 5],
      [x - w / 2 + 4, z + d / 2 - 6],
      [x + w / 2 - 5, z - d / 2 + 6],
      [x + w / 2 - 5, z + d / 2 - 5],
    ]
    for (const [sx, sz] of spots) {
      const h = 1.8 + rand() * 0.9
      const r = 1.3 + rand() * 0.6
      b.add(new THREE.CylinderGeometry(r * 0.78, r, h, 12), MAT.straw, M(sx, h / 2, sz))
      b.add(new THREE.ConeGeometry(r * 0.8, 0.9, 12), MAT.strawLight, M(sx, h + 0.45, sz))
      colliders.push({ minX: sx - r, maxX: sx + r, minZ: sz - r, maxZ: sz + r })
    }

    // 石碾子
    const rx = x + 3
    const rz = z + 1
    b.add(new THREE.CylinderGeometry(0.52, 0.52, 0.9, 14), MAT.stone, M(rx, 0.52, rz))
    // 碾盘
    b.add(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 16), MAT.stone, M(rx, 0.04, rz))
    // 木框和推杆
    b.add(new THREE.BoxGeometry(1.1, 0.1, 0.12), MAT.wood, M(rx, 1.0, rz))
    b.add(new THREE.BoxGeometry(0.12, 0.1, 1.6), MAT.wood, M(rx, 1.0, rz + 0.8))
    colliders.push({ minX: rx - 0.6, maxX: rx + 0.6, minZ: rz - 0.6, maxZ: rz + 0.6 })

    // 木叉
    b.add(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), MAT.wood, TR(x - 6, 0.6, z + 4, 0.3))
  }

  // ---------------- 小卖部 ----------------
  {
    const { x, z, w, d } = VILLAGE.shop
    const h = 2.8
    // 墙
    b.add(new THREE.BoxGeometry(w, h, 0.3), MAT.brick, M(x, h / 2, z - d / 2))
    b.add(new THREE.BoxGeometry(w, h, 0.3), MAT.brick, M(x, h / 2, z + d / 2))
    b.add(new THREE.BoxGeometry(0.3, h, d), MAT.brick, M(x - w / 2, h / 2, z))
    // 正面（朝西，临街）留门洞：用两段墙
    b.add(new THREE.BoxGeometry(0.3, h, d * 0.34), MAT.brick, M(x + w / 2, h / 2, z - d * 0.33))
    b.add(new THREE.BoxGeometry(0.3, h, d * 0.34), MAT.brick, M(x + w / 2, h / 2, z + d * 0.33))
    // 门楣
    b.add(new THREE.BoxGeometry(0.3, 0.5, d * 0.32), MAT.brick, M(x + w / 2, h - 0.25, z))

    // 单坡屋顶
    const roof = new THREE.BoxGeometry(w + 0.5, 0.14, d + 0.6)
    b.add(roof, MAT.roof, new THREE.Matrix4().makeRotationZ(-0.08).premultiply(M(x, h + 0.05, z)))

    // 招牌：木牌 + 两根吊绳
    b.add(new THREE.BoxGeometry(0.08, 0.55, 2.6), MAT.wood, M(x + w / 2 + 0.2, h - 0.55, z))
    for (const dz of [-1.1, 1.1]) {
      b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 4), MAT.dark, M(x + w / 2 + 0.2, h - 0.15, z + dz))
    }

    // 台阶
    b.add(new THREE.BoxGeometry(0.9, 0.14, 1.6), MAT.stone, M(x + w / 2 + 0.45, 0.07, z))
    b.add(new THREE.BoxGeometry(1.3, 0.14, 1.8), MAT.stone, M(x + w / 2 + 0.65, 0.14, z))

    // 台阶上的空啤酒瓶
    for (let i = 0; i < 3; i++) {
      b.add(new THREE.CylinderGeometry(0.035, 0.04, 0.24, 8), MAT.glass, M(x + w / 2 + 0.5 + i * 0.14, 0.24, z + 0.5))
    }

    colliders.push({ minX: x - w / 2 - 0.2, maxX: x + w / 2 + 0.2, minZ: z - d / 2 - 0.2, maxZ: z + d / 2 + 0.2 })
  }

  // ---------------- 水坑 ----------------
  {
    const { x, z, rx, rz } = VILLAGE.pond

    // 水面
    const waterGeo = new THREE.CircleGeometry(1, 40)
    waterGeo.rotateX(-Math.PI / 2)
    waterGeo.scale(rx, 1, rz)
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x3f5a63,
      roughness: 0.08,
      metalness: 0.3,
      envMapIntensity: 1.6,
    })
    b.add(waterGeo, waterMat, M(x, -0.12, z))

    // 岸：一圈倾斜的土坡
    const bankGeo = new THREE.CylinderGeometry(1, 1.12, 0.5, 40, 1, true)
    bankGeo.scale(rx + 1.2, 1, rz + 1.2)
    b.add(bankGeo, MAT.dirt, M(x, 0.02, z))

    // 岸边的柳树
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.6
      const tx = x + Math.cos(a) * (rx + 3)
      const tz = z + Math.sin(a) * (rz + 3)
      b.add(new THREE.CylinderGeometry(0.16, 0.24, 2.6, 7), MAT.wood, M(tx, 1.3, tz))
      // 下垂的枝条
      for (let k = 0; k < 7; k++) {
        const ang = (k / 7) * Math.PI * 2
        const lx = tx + Math.cos(ang) * 0.5
        const lz = tz + Math.sin(ang) * 0.5
        b.add(new THREE.ConeGeometry(0.28, 1.8, 4), MAT.leaf2, M(lx, 2.3, lz))
      }
      colliders.push({ minX: tx - 0.35, maxX: tx + 0.35, minZ: tz - 0.35, maxZ: tz + 0.35 })
    }

    // 芦苇
    for (let i = 0; i < 10; i++) {
      const a = rand() * Math.PI * 2
      const px = x + Math.cos(a) * (rx - 1)
      const pz = z + Math.sin(a) * (rz - 1)
      b.add(new THREE.CylinderGeometry(0.012, 0.016, 0.9, 4), MAT.leaf, M(px, 0.4, pz))
      b.add(new THREE.CylinderGeometry(0.02, 0.035, 0.18, 5), MAT.straw, M(px, 0.92, pz))
    }

    // 洗衣石板
    b.add(new THREE.BoxGeometry(1.2, 0.1, 0.7), MAT.stone, M(x + rx + 1.6, 0.14, z + 2))
  }

  // ---------------- 村口大槐树 ----------------
  {
    const { x, z } = VILLAGE.tree

    // 树干
    b.add(new THREE.CylinderGeometry(0.42, 0.62, 4.2, 9), MAT.wood, M(x, 2.1, z))
    // 三根主枝
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      b.add(
        new THREE.CylinderGeometry(0.12, 0.2, 2.6, 7),
        MAT.wood,
        new THREE.Matrix4()
          .makeRotationZ(Math.cos(a) * 0.55)
          .premultiply(new THREE.Matrix4().makeRotationX(Math.sin(a) * 0.55))
          .premultiply(M(x + Math.cos(a) * 0.9, 4.2, z + Math.sin(a) * 0.9)),
      )
    }
    // 树冠：一堆球
    const blobs: [number, number, number, number][] = [
      [0, 6.4, 0, 2.4],
      [2.0, 6.0, 0.8, 1.7],
      [-1.9, 6.2, -0.6, 1.8],
      [0.7, 7.4, -1.6, 1.6],
      [-0.9, 7.2, 1.7, 1.5],
      [1.8, 5.2, -1.9, 1.3],
    ]
    for (const [ox, oy, oz, r] of blobs) {
      b.add(new THREE.IcosahedronGeometry(r, 1), MAT.leaf, M(x + ox, oy, z + oz))
    }
    colliders.push({ minX: x - 0.7, maxX: x + 0.7, minZ: z - 0.7, maxZ: z + 0.7 })

    // 石碾子（树下这盘更老）
    b.add(new THREE.CylinderGeometry(0.9, 0.9, 0.1, 16), MAT.stone, M(x + 3.2, 0.05, z + 0.6))
    b.add(new THREE.CylinderGeometry(0.48, 0.48, 0.85, 14), MAT.stone, M(x + 3.2, 0.5, z + 0.6))
    b.add(new THREE.BoxGeometry(0.1, 0.1, 1.8), MAT.wood, M(x + 3.2, 0.95, z + 1.4))

    // 三条长凳
    for (let i = 0; i < 3; i++) {
      const bx = x - 4 + i * 3.2
      const bz = z + 2.6
      b.add(new THREE.BoxGeometry(2.2, 0.08, 0.4), MAT.wood, M(bx, 0.44, bz))
      b.add(new THREE.BoxGeometry(0.3, 0.42, 0.35), MAT.brick, M(bx - 0.85, 0.21, bz))
      b.add(new THREE.BoxGeometry(0.3, 0.42, 0.35), MAT.brick, M(bx + 0.85, 0.21, bz))
    }
  }

  // ---------------- 机井房 ----------------
  {
    const { x, z } = VILLAGE.kiln
    const s = 4
    const h = 2.6
    b.add(new THREE.BoxGeometry(s, h, 0.3), MAT.brick, M(x, h / 2, z - s / 2))
    b.add(new THREE.BoxGeometry(s, h, 0.3), MAT.brick, M(x, h / 2, z + s / 2))
    b.add(new THREE.BoxGeometry(0.3, h, s), MAT.brick, M(x - s / 2, h / 2, z))
    b.add(new THREE.BoxGeometry(0.3, h, s), MAT.brick, M(x + s / 2, h / 2, z))
    // 平顶
    b.add(new THREE.BoxGeometry(s + 0.4, 0.16, s + 0.4), MAT.stone, M(x, h + 0.08, z))
    // 门洞（正面挖一块深色）
    b.add(new THREE.BoxGeometry(0.1, 1.9, 1.0), MAT.dark, M(x + s / 2 + 0.02, 0.95, z))

    // 旁边立着的水泥管
    b.add(new THREE.CylinderGeometry(0.4, 0.4, 1.2, 12, 1, true), MAT.stone, M(x + 3.5, 0.6, z + 1))
    // 井口
    b.add(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 14), MAT.dark, M(x + 2.4, 0.06, z + 2.6))

    colliders.push({ minX: x - s / 2 - 0.2, maxX: x + s / 2 + 0.2, minZ: z - s / 2 - 0.2, maxZ: z + s / 2 + 0.2 })
  }

  b.build(root, true, true)
  return { group: root, colliders }
}
