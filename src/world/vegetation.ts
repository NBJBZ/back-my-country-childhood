/**
 * 院子里的植被：墙根杂草、院角草、墙上爬藤、野花、狗尾巴草、门墩旁的草。
 *
 * 全部走 Batcher 合批 —— 上千根草最后只剩十来个 mesh（按材质分）。
 * 风摆由 makeSway 在顶点着色器里做，根部不动、梢上摇，CPU 每帧零开销。
 * 随机数用固定种子，刷新页面时每根草的位置都一样，方便对比美术效果。
 */
import * as THREE from 'three'
import { Batcher, M } from './build'
import { getMaterials, makeSway } from './materials'

/** 墙内表面到院子中心的距离；草贴着砖缝长，所以基准线往里收一点 */
const WALL_IN = 10.825
const WALL = 10.62

type Rnd = () => number
type Weed = (x: number, z: number, scale?: number) => void

/** mulberry32：定种子、无状态、够用的小伪随机 */
function mulberry32(seed: number): Rnd {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 一根草叶。
 * 先把圆锥底边抬到原点再旋转，这样倾斜只改朝向、不抬根，草根始终咬在地里。
 */
function addBlade(
  b: Batcher,
  mat: THREE.Material,
  x: number,
  z: number,
  h: number,
  r: number,
  tilt: number,
  dir: number,
) {
  const g = new THREE.ConeGeometry(r, h, 3, 1, true)
  g.translate(0, h / 2, 0)
  const m = new THREE.Matrix4().makeTranslation(x, -0.01, z)
  m.multiply(new THREE.Matrix4().makeRotationY(dir))
  m.multiply(new THREE.Matrix4().makeRotationZ(tilt))
  b.add(g, mat, m)
}

/** 一簇杂草：几根叶子从一个点散开，高矮随机，避免看起来像梳子 */
function weedClump(
  b: Batcher,
  mats: [THREE.Material, THREE.Material],
  x: number,
  z: number,
  rand: Rnd,
  minBlades = 3,
  maxBlades = 6,
  scale = 1,
): number {
  const n = minBlades + Math.floor(rand() * (maxBlades - minBlades + 1))
  for (let i = 0; i < n; i++) {
    addBlade(
      b,
      rand() > 0.5 ? mats[0] : mats[1],
      x + (rand() - 0.5) * 0.22,
      z + (rand() - 0.5) * 0.22,
      (0.12 + rand() * 0.3) * scale,
      0.008 + rand() * 0.006,
      0.1 + rand() * 0.45,
      rand() * Math.PI * 2,
    )
  }
  return n
}

/** 两根点之间架一根圆柱，用来拼弯弯曲曲的藤 */
function addSegment(
  b: Batcher,
  mat: THREE.Material,
  a: THREE.Vector3,
  c: THREE.Vector3,
  rTop: number,
  rBottom: number,
) {
  const dir = new THREE.Vector3().subVectors(c, a)
  const len = dir.length()
  if (len < 1e-4) return
  const g = new THREE.CylinderGeometry(rTop, rBottom, len, 4, 1, true)
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  )
  const mid = new THREE.Vector3().addVectors(a, c).multiplyScalar(0.5)
  b.add(g, mat, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)))
}

/** 藤上的叶片：压扁一点的小叶球，随机朝向，免得一大片球看起来像葡萄 */
function addLeafBall(
  b: Batcher,
  mat: THREE.Material,
  p: THREE.Vector3,
  r: number,
  rand: Rnd,
) {
  const g = new THREE.IcosahedronGeometry(r, 0)
  g.scale(1, 0.75, 1)
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rand() * 0.7, rand() * Math.PI * 2, rand() * 0.7),
  )
  b.add(g, mat, new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)))
}

/**
 * 一道爬藤。
 * 主干不是直线：横向按 sin 偏一个常数相位，模拟藤蔓找缝隙往上爬的样子。
 */
function vine(
  b: Batcher,
  mat: THREE.Material,
  x: number,
  z: number,
  tanX: number,
  tanZ: number,
  nx: number,
  nz: number,
  h: number,
  rand: Rnd,
): number {
  const phase = rand() * Math.PI * 2
  const steps = Math.max(6, Math.round(h / 0.2)) // 每 20 厘米一个节点
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const lateral = Math.sin(t * 4.6 + phase) * 0.22 * t
    // 离墙 5 厘米左右，叶子才不会穿进砖里
    const offWall = 0.05 + Math.sin(t * 9 + phase) * 0.015
    pts.push(
      new THREE.Vector3(
        x + tanX * lateral + nx * offWall,
        t * h,
        z + tanZ * lateral + nz * offWall,
      ),
    )
  }
  for (let i = 0; i < steps; i++) {
    const r0 = 0.028 - (0.014 * i) / steps
    const r1 = 0.028 - (0.014 * (i + 1)) / steps
    addSegment(b, mat, pts[i], pts[i + 1], r1, r0)
  }
  let leaves = 0
  for (let i = 1; i <= steps; i++) {
    const per = 2 + (rand() > 0.5 ? 1 : 0)
    for (let j = 0; j < per; j++) {
      const p = pts[i].clone()
      p.x += nx * (0.05 + rand() * 0.09) + tanX * (rand() - 0.5) * 0.3
      p.z += nz * (0.05 + rand() * 0.09) + tanZ * (rand() - 0.5) * 0.3
      p.y += (rand() - 0.5) * 0.08
      addLeafBall(b, mat, p, 0.06 + rand() * 0.06, rand)
      leaves++
    }
  }
  return leaves
}

/** 一朵野花：细杆 + 压扁的花头，花头挂在杆梢而不是原点 */
function addFlower(
  b: Batcher,
  stemMat: THREE.Material,
  headMat: THREE.Material,
  x: number,
  z: number,
  rand: Rnd,
) {
  const h = 0.15 + rand() * 0.15
  const m = new THREE.Matrix4().makeTranslation(x, -0.01, z)
  m.multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI * 2))
  m.multiply(new THREE.Matrix4().makeRotationZ(0.06 + rand() * 0.15))
  const stem = new THREE.CylinderGeometry(0.0035, 0.0055, h, 3, 1, true)
  stem.translate(0, h / 2, 0)
  b.add(stem, stemMat, m)
  const head = new THREE.IcosahedronGeometry(0.03 + rand() * 0.02, 0)
  head.scale(1, 0.5, 1)
  const tip = new THREE.Vector3(0, h, 0).applyMatrix4(m)
  b.add(head, headMat, M(tip.x, tip.y, tip.z))
}

/** 一丛狗尾巴草：底下几片叶，上面一两根带穗的秆 */
function addDogtail(
  b: Batcher,
  bladeMat: THREE.Material,
  earMat: THREE.Material,
  x: number,
  z: number,
  rand: Rnd,
) {
  const n = 4 + Math.floor(rand() * 4)
  for (let i = 0; i < n; i++) {
    addBlade(
      b,
      bladeMat,
      x + (rand() - 0.5) * 0.32,
      z + (rand() - 0.5) * 0.32,
      0.28 + rand() * 0.22,
      0.009,
      0.1 + rand() * 0.4,
      rand() * Math.PI * 2,
    )
  }
  const heads = 1 + Math.floor(rand() * 2)
  for (let i = 0; i < heads; i++) {
    const h = 0.45 + rand() * 0.22
    const m = new THREE.Matrix4().makeTranslation(
      x + (rand() - 0.5) * 0.22,
      -0.01,
      z + (rand() - 0.5) * 0.22,
    )
    m.multiply(new THREE.Matrix4().makeRotationY(rand() * Math.PI * 2))
    m.multiply(new THREE.Matrix4().makeRotationZ(0.04 + rand() * 0.14))
    const stem = new THREE.CylinderGeometry(0.005, 0.008, h, 3, 1, true)
    stem.translate(0, h / 2, 0)
    b.add(stem, earMat, m)
    const tip = new THREE.Vector3(0, h, 0).applyMatrix4(m)
    const ear = new THREE.IcosahedronGeometry(0.05, 0)
    ear.scale(0.72, 1.5, 0.72)
    b.add(ear, earMat, M(tip.x, tip.y + 0.03, tip.z))
  }
}

/**
 * 贴着墙根随机取一个点。
 * 门口的通道、东厢房和正房背后要排除 —— 那里要么被房子占着，要么根本看不见。
 */
function edgeSpot(rand: Rnd, dMin: number, dMax: number): { x: number; z: number } {
  for (let k = 0; k < 12; k++) {
    const side = Math.floor(rand() * 4)
    const d = dMin + rand() * (dMax - dMin)
    const a = (rand() - 0.5) * 20.4
    if (side === 0 && Math.abs(a) > 6.3) return { x: a, z: -(WALL_IN - d) }
    if (side === 1 && Math.abs(a) > 2.5) return { x: a, z: WALL_IN - d }
    if (side === 2) return { x: -(WALL_IN - d), z: a }
    if (side === 3 && Math.abs(a) > 3.6) return { x: WALL_IN - d, z: a }
  }
  return { x: -9.6, z: -9.6 }
}

// ---- 沿四面墙撒草：真实院子里草最旺的就是墙根 ----
function wallWeeds(weed: Weed, rand: Rnd) {
  for (let x = -10.1; x <= 10.1; x += 1.2 + rand() * 1.3) {
    if (Math.abs(x) > 6.2) weed(x + (rand() - 0.5) * 0.2, -WALL) // 正房背后那道缝进不去
  }
  for (let x = -10.1; x <= 10.1; x += 1.2 + rand() * 1.3) {
    if (Math.abs(x) > 2.4) weed(x + (rand() - 0.5) * 0.2, WALL) // 门口走人要空出来
  }
  for (let z = -10.1; z <= 10.1; z += 1.2 + rand() * 1.3) {
    weed(-WALL, z + (rand() - 0.5) * 0.2)
  }
  for (let z = -10.1; z <= 10.1; z += 1.2 + rand() * 1.3) {
    if (Math.abs(z) > 3.6) weed(WALL, z + (rand() - 0.5) * 0.2) // 东厢房贴着东墙
  }
}

// ---- 院角：雨水汇在这儿，草更密更高 ----
function cornerClumps(weed: Weed) {
  for (const [sx, sz] of [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ] as const) {
    weed(sx * 10.3, sz * 10.3, 1.15)
    weed(sx * 9.98, sz * 10.45, 1.25)
    weed(sx * 10.5, sz * 9.92, 1.3)
  }
}

// ---- 爬藤：沿墙内侧往上爬 ----
function wallVines(b: Batcher, mat: THREE.Material, rand: Rnd): number {
  const spots: Array<[number, number, number, number, number, number]> = [
    // x, z, 沿墙方向(单位向量), 院子方向(单位向量)
    [-9.4, -10.7, 1, 0, 0, 1],
    [8.6, -10.7, -1, 0, 0, 1],
    [-4.4, 10.7, 1, 0, 0, -1],
    [5.2, 10.7, -1, 0, 0, -1],
    [-10.7, -7.4, 0, 1, 1, 0],
    [-10.7, 6.2, 0, -1, 1, 0],
    [10.7, -8.4, 0, 1, -1, 0],
    [10.7, 6.6, 0, -1, -1, 0],
  ]
  let leaves = 0
  for (const s of spots) {
    leaves += vine(b, mat, s[0], s[1], s[2], s[3], s[4], s[5], 1.4 + rand() * 0.8, rand)
  }
  return leaves
}

export function buildVegetation(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'vegetation'
  const b = new Batcher()
  const m = getMaterials()

  // 风摆量都很小：草地是轻轻抖，不是水草那样飘
  const grass = makeSway(m.leaf, 0.045, 1.3, 0.4)
  const grass2 = makeSway(m.leaf2, 0.045, 1.05, 0.4)
  const vineMat = makeSway(m.leaf2, 0.012, 0.9, 2.0)
  const earMat = makeSway(m.strawLight, 0.07, 1.2, 1.0)
  // 花和杆用同参数的风摆，摆起来才是一根整体的花，不会头和杆分家
  const flowerStem = makeSway(m.leaf, 0.05, 1.15, 0.35)
  const flowerWhite = makeSway(m.flower, 0.05, 1.15, 0.35)
  const flowerYellow = makeSway(m.flowerYellow, 0.05, 1.15, 0.35)

  const rand = mulberry32(20260413)
  let clumps = 0
  let blades = 0

  const weed: Weed = (x, z, scale = 1) => {
    blades += weedClump(b, [grass, grass2], x, z, rand, 3, 6, scale)
    clumps++
  }

  wallWeeds(weed, rand)
  cornerClumps(weed)

  const leaves = wallVines(b, vineMat, rand)

  // ---- 野花：撒在草丛之间，白花多、黄花少 ----
  for (let i = 0; i < 34; i++) {
    const p = edgeSpot(rand, 0.3, 0.9)
    addFlower(b, flowerStem, rand() > 0.4 ? flowerWhite : flowerYellow, p.x, p.z, rand)
  }

  // ---- 狗尾巴草：离墙半米左右，比杂草高一头，逆光时穗子最出彩 ----
  for (let i = 0; i < 12; i++) {
    const p = edgeSpot(rand, 0.55, 1.15)
    addDogtail(b, grass, earMat, p.x, p.z, rand)
  }

  // ---- 门墩旁的草：门口人来人往反而踩不到墙角，长得最旺 ----
  for (const gx of [-1.45, 1.45]) {
    weed(gx, 10.4, 1.1)
    weed(gx * 1.3, 10.15, 0.95)
  }

  b.build(group, true, true)

  // 季节系统要改草色：把克隆出来的这几份材质交给外面，换季时直接改 color
  group.userData.mats = {
    grass,
    grass2,
    vine: vineMat,
    straw: earMat,
    flower: flowerWhite,
    flowerYellow,
  }

  // 万一以后改参数改超了预算，控制台能直接看到（不参与渲染）
  let tris = 0
  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) tris += mesh.geometry.getAttribute('position').count / 3
  })
  group.userData.stats = { clumps, blades, leaves, tris: Math.round(tris) }

  return group
}
