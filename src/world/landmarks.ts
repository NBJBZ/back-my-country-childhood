/**
 * 村子里的几处地标：场院、小卖部、水坑、村口大槐树、机井房。
 *
 * 这些东西不是背景板，是玩法发生的地方：场院上打滚、水坑边打水漂、
 * 大槐树下坐着、小卖部买冰棍。所以每个都要有能站住脚的细节。
 *
 * 坐标一律从 layout 里取，不在这里另起一套数字——地标和房子、街道、田
 * 之间只要对不上一次，整个村子的尺度感就散了。
 *
 * 合批：全部走同一个 Batcher，最后按材质合并成十来个 mesh。
 * 只有水面、招牌、啤酒瓶三处需要单独的手感，各留一次 draw call。
 */
import * as THREE from 'three'
import { Batcher, M, TR, wallGeo, gableRoofGeo } from './build'
import { getMaterials, type MaterialLib } from './materials'
import { VILLAGE } from './layout'

export interface LandmarkCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

type Rand = () => number

/** 固定种子的伪随机：柳条和芦苇的散乱每次刷新都得一模一样 */
function mulberry32(seed: number): Rand {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const RX = (a: number) => new THREE.Matrix4().makeRotationX(a)
const RZ = (a: number) => new THREE.Matrix4().makeRotationZ(a)

/** 先绕自身的 Z、X、Y 转，再平移到 (x, y, z)；倒下的东西才不会浮空 */
function at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  return TR(x, y, z, ry).multiply(RX(rx)).multiply(RZ(rz))
}

/** 把局部坐标 (u 沿 X, v 沿 Z) 按 ry 转到世界坐标，和 box(..., ry) 的口径一致 */
function loc(x: number, z: number, ry: number, u: number, v: number): [number, number] {
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  return [x + u * c + v * s, z - u * s + v * c]
}

const UP = new THREE.Vector3(0, 1, 0)

/**
 * 一根从 a 长到 c 的圆柱（a 端半径 rA，c 端半径 rC）。
 *
 * 枝条、推杆、芦苇、叉齿全是「两点之间一根棍」，
 * 与其每个地方手算旋转角和长度，不如统一用这个函数——省事，也不会转错轴。
 */
function rod(
  b: Batcher,
  mat: THREE.Material,
  rA: number,
  rC: number,
  a: THREE.Vector3,
  c: THREE.Vector3,
  seg = 6,
): void {
  const dir = new THREE.Vector3().subVectors(c, a)
  const len = dir.length()
  if (len < 1e-4) return
  const geo = new THREE.CylinderGeometry(rC, rA, len, seg, 1, false)
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize())
  const mtx = new THREE.Matrix4().makeRotationFromQuaternion(q)
  mtx.setPosition(new THREE.Vector3().addVectors(a, c).multiplyScalar(0.5))
  b.add(geo, mat, mtx)
}

// ---------------------------------------------------------------- 场院

/** 一个麦秸垛：下粗上细的垛身 + 收成尖的垛顶 + 底下一圈散秸 */
function strawStack(
  b: Batcher,
  m: MaterialLib,
  x: number,
  z: number,
  r: number,
  h: number,
  light: boolean,
): void {
  const mat = light ? m.strawLight : m.straw
  const bodyH = h * 0.62
  const coneH = h - bodyH
  const seg = 12
  // 垛身（看不见顶面，省掉端盖）
  b.add(new THREE.CylinderGeometry(r * 0.9, r, bodyH, seg, 1, true), mat, M(x, bodyH / 2, z))
  // 垛顶：收成锥形
  b.add(new THREE.CylinderGeometry(r * 0.04, r * 0.92, coneH, seg, 1, true), mat, M(x, bodyH + coneH / 2, z))
  // 垛底散落的麦秸，让垛子像是坐在地上而不是插在地上
  b.add(new THREE.CylinderGeometry(r * 1.1, r * 1.16, 0.14, seg, 1, true), m.strawLight, M(x, 0.07, z))
}

/** 石碾子：横躺的石头轱辘 + 木框 + 一根推杆 */
function stoneRoller(b: Batcher, m: MaterialLib, x: number, z: number, ry: number): void {
  // 轱辘：绕 Z 转 90 度，轴向落到 X 上
  b.add(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 18), m.stone, at(x, 0.5, z, 0, ry, Math.PI / 2))
  // 两块帮板
  for (const u of [-0.56, 0.56]) {
    const [px, pz] = loc(x, z, ry, u, 0)
    b.box(0.1, 0.72, 0.52, m.wood, px, 0.54, pz, ry)
  }
  // 上横撑
  const [cxp, czp] = loc(x, z, ry, 0, 0)
  b.box(1.34, 0.1, 0.16, m.wood, cxp, 0.93, czp, ry)
  // 轴
  const [ax0, az0] = loc(x, z, ry, -0.72, 0)
  const [ax1, az1] = loc(x, z, ry, 0.72, 0)
  rod(b, m.wood, 0.055, 0.055, new THREE.Vector3(ax0, 0.5, az0), new THREE.Vector3(ax1, 0.5, az1), 6)
  // 推杆：人扶着在前面走，杆子斜着翘起来一点
  const [p0x, p0z] = loc(x, z, ry, 0, 0.12)
  const [p1x, p1z] = loc(x, z, ry, 0, 2.6)
  rod(b, m.wood, 0.05, 0.042, new THREE.Vector3(p0x, 0.93, p0z), new THREE.Vector3(p1x, 1.16, p1z), 6)
}

/** 木叉：一根手杆 + 交叉的两根横木 + 三根尖齿，随手扔在墙角 */
function hayFork(b: Batcher, m: MaterialLib, x: number, z: number, ry: number): void {
  const [bx, bz] = loc(x, z, ry, 0, -1.2)
  const [hx, hz] = loc(x, z, ry, 0, 1.0)
  rod(b, m.wood, 0.03, 0.026, new THREE.Vector3(bx, 0.05, bz), new THREE.Vector3(hx, 0.07, hz), 6)
  // 交叉的两根横木
  for (const s of [-1, 1]) {
    const [ax, az] = loc(x, z, ry, 0.3 * s, 0.82)
    const [cx, cz] = loc(x, z, ry, -0.28 * s, 1.16)
    rod(b, m.wood, 0.022, 0.018, new THREE.Vector3(ax, 0.05, az), new THREE.Vector3(cx, 0.06, cz), 5)
  }
  // 三根尖齿
  for (const s of [-1, 0, 1]) {
    const [ax, az] = loc(x, z, ry, 0.14 * s, 0.98)
    const [cx, cz] = loc(x, z, ry, 0.42 * s, 1.82)
    rod(b, m.wood, 0.015, 0.005, new THREE.Vector3(ax, 0.06, az), new THREE.Vector3(cx, 0.07, cz), 4)
  }
}

function buildYard(b: Batcher, m: MaterialLib, cols: LandmarkCollider[]): void {
  const { x, z, w, d } = VILLAGE.yard

  // 压实的空地：比土路浅、比土路硬，抬高 8 毫米压住地面，免得两层皮打架
  const ground = new THREE.PlaneGeometry(w, d)
  const uv = ground.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 0.55, uv.getY(i) * d * 0.55)
  b.add(ground, m.path, new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(M(x, 0.008, z)))

  // 四周的麦秸垛：[x 偏移, z 偏移, 半径, 高, 用亮麦秸?]
  const stacks: Array<[number, number, number, number, boolean]> = [
    [-15.5, -12, 1.7, 2.55, false],
    [15, -12.5, 1.5, 2.2, true],
    [-15, 12.5, 1.6, 2.35, true],
    [15.5, 12, 1.55, 2.05, false],
    [1.5, -14, 1.3, 1.85, true],
  ]
  for (const [dx, dz, r, h, light] of stacks) {
    const sx = x + dx
    const sz = z + dz
    strawStack(b, m, sx, sz, r, h, light)
    cols.push({
      minX: sx - r * 1.12,
      maxX: sx + r * 1.12,
      minZ: sz - r * 1.12,
      maxZ: sz + r * 1.12,
    })
  }

  // 场子中间的石碾子，斜着停
  stoneRoller(b, m, x - 4.5, z + 3.5, 0.42)
  // 角落里的木叉
  hayFork(b, m, x + 12.5, z - 11.5, -0.9)
}

// ---------------------------------------------------------------- 小卖部

function buildShop(b: Batcher, m: MaterialLib, cols: LandmarkCollider[]): void {
  const { x, z, w, d } = VILLAGE.shop
  const PL = 0.25 // 台基高
  const H = 2.8 // 檐高
  const y0 = PL
  const yTop = PL + H
  const xW = x - w / 2 // 西面，临主街
  const xE = x + w / 2
  const zN = z - d / 2
  const zS = z + d / 2

  // 台基（比墙皮大一圈，下雨不会顺着墙根往里灌）
  b.box(w + 0.4, PL, d + 0.4, m.stone, x, PL / 2, z)

  // 四面砖墙：用 wallGeo，砖的尺寸到哪面墙上都一样大
  b.add(
    wallGeo(d, H),
    m.brick,
    new THREE.Matrix4().makeRotationY(-Math.PI / 2).premultiply(M(xW, y0 + H / 2, z)),
  )
  b.add(
    wallGeo(d, H),
    m.brick,
    new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(M(xE, y0 + H / 2, z)),
  )
  b.add(
    wallGeo(w, H),
    m.brick,
    new THREE.Matrix4().makeRotationY(Math.PI).premultiply(M(x, y0 + H / 2, zN)),
  )
  b.add(wallGeo(w, H), m.brick, M(x, y0 + H / 2, zS))

  // 四个墙角，给薄墙补出厚度
  for (const cx of [xW, xE]) {
    for (const cz of [zN, zS]) b.box(0.28, H, 0.28, m.brick, cx, y0 + H / 2, cz)
  }

  // 屋顶：脊沿南北向（Z），临街这边就是一道檐口 + 挑檐
  b.add(
    gableRoofGeo(d + 1.2, w + 0.9, 1.15),
    m.roof,
    new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(M(x, yTop, z)),
  )
  // 屋脊
  b.box(0.26, 0.16, d + 1.2, m.roof, x, yTop + 1.16, z)
  // 临街的檐口板
  b.box(0.12, 0.2, d + 1.2, m.roof, x - (w + 0.9) / 2 + 0.06, yTop + 0.03, z)

  // ---- 正面：门 + 窗 ----
  const dz = z + 1.4
  const fz = xW - 0.035

  // 门扇
  b.box(0.07, 1.9, 1.06, m.wood, fz, y0 + 0.95, dz)
  // 门框
  b.box(0.1, 2.0, 0.1, m.wood, fz - 0.02, y0 + 1.0, dz - 0.58)
  b.box(0.1, 2.0, 0.1, m.wood, fz - 0.02, y0 + 1.0, dz + 0.58)
  b.box(0.12, 0.12, 1.26, m.wood, fz - 0.02, y0 + 2.06, dz)
  // 门上的小玻璃
  b.box(0.02, 0.55, 0.6, m.glass, fz - 0.05, y0 + 1.52, dz)

  const wz = z - 1.5
  // 窗玻璃
  b.box(0.03, 1.15, 1.5, m.glass, fz - 0.04, y0 + 1.72, wz)
  // 窗框
  b.box(0.1, 1.25, 0.1, m.wood, fz - 0.03, y0 + 1.72, wz - 0.75)
  b.box(0.1, 1.25, 0.1, m.wood, fz - 0.03, y0 + 1.72, wz + 0.75)
  b.box(0.1, 0.1, 1.6, m.wood, fz - 0.03, y0 + 2.32, wz)
  b.box(0.1, 0.1, 1.6, m.wood, fz - 0.03, y0 + 1.12, wz)
  // 十字棂
  b.box(0.07, 1.13, 0.05, m.wood, fz - 0.05, y0 + 1.72, wz)
  b.box(0.07, 0.05, 1.48, m.wood, fz - 0.05, y0 + 1.72, wz)
  // 窗台
  b.box(0.22, 0.08, 1.66, m.stone, fz - 0.06, y0 + 1.06, wz)

  // 门口两级台阶
  b.box(0.55, 0.26, 1.7, m.stone, xW - 0.275, 0.13, dz)
  b.box(0.55, 0.13, 2.0, m.stone, xW - 0.82, 0.065, dz)

  // 台阶上两个空啤酒瓶（绿棒子，单独一个材质好调色）
  const bottleMat = m.glass.clone()
  bottleMat.color.set(0x2f5b3a)
  bottleMat.roughness = 0.16
  const bottles: Array<[number, number]> = [
    [xW - 0.34, dz - 0.6],
    [xW - 0.46, dz - 0.73],
  ]
  for (const [bxp, bzp] of bottles) {
    b.cyl(0.042, 0.042, 0.2, 8, bottleMat, bxp, 0.36, bzp)
    b.cyl(0.016, 0.038, 0.11, 6, bottleMat, bxp, 0.515, bzp)
  }

  // 招牌：挂在挑檐下面，两根吊绳吊着一块横木牌（不写字——村里小卖部多半就是块白茬板）
  const signMat = m.wood.clone()
  signMat.color.set(0x9a6b42)
  const sxp = xW - 0.26
  b.box(0.07, 0.46, 1.7, signMat, sxp, 2.62, dz)
  // 牌面下沿加一道木条，让板子有厚度
  b.box(0.1, 0.05, 1.74, signMat, sxp - 0.01, 2.37, dz)
  for (const o of [-0.7, 0.7]) {
    rod(b, m.dark, 0.014, 0.014, new THREE.Vector3(sxp, 3.06, dz + o), new THREE.Vector3(sxp, 2.85, dz + o), 4)
  }

  // 墙根：一个倒扣的塑料盆
  b.cyl(0.16, 0.3, 0.15, 12, m.terracotta, xW - 0.34, 0.075, zS - 0.75)
  // 一个攒着的纸箱
  b.box(0.48, 0.4, 0.42, m.strawLight, xW - 0.38, 0.2, zS - 1.55, 0.22)
  b.box(0.5, 0.02, 0.44, m.dark, xW - 0.38, 0.41, zS - 1.55, 0.22)

  cols.push({ minX: xW - 0.2, maxX: xE + 0.2, minZ: zN - 0.2, maxZ: zS + 0.2 })
}

// ---------------------------------------------------------------- 水坑

/**
 * 一圈岸：内外两条椭圆环之间铺一层斜面。
 *
 * rOuter 是离坑心远的那条环，rInner 是里面那条；两条各自带高度，
 * 所以既能做「向外爬高的土堤」，也能做「落回地面的缓坡」。
 * 法线的绕序统一成朝上，从外面看才不会被剔除。
 */
function bankRing(
  rx: number,
  rz: number,
  rOuter: number,
  yOuter: number,
  rInner: number,
  yInner: number,
  seg = 52,
): THREE.BufferGeometry {
  const pos: number[] = []
  const uvs: number[] = []
  const P = (r: number, y: number, a: number): [number, number, number] => [
    Math.cos(a) * rx * r,
    y,
    Math.sin(a) * rz * r,
  ]
  const tri = (
    p: [number, number, number],
    q: [number, number, number],
    s: [number, number, number],
  ) => {
    pos.push(...p, ...q, ...s)
    uvs.push(p[0] * 0.35, p[2] * 0.35, q[0] * 0.35, q[2] * 0.35, s[0] * 0.35, s[2] * 0.35)
  }
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2
    const a1 = ((i + 1) / seg) * Math.PI * 2
    const o0 = P(rOuter, yOuter, a0)
    const o1 = P(rOuter, yOuter, a1)
    const i0 = P(rInner, yInner, a0)
    const i1 = P(rInner, yInner, a1)
    tri(o0, i0, i1)
    tri(o0, i1, o1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.computeVertexNormals()
  return g
}

/** 一棵柳树：矮墩墩的树干，枝条一直垂到水面附近 */
function willow(b: Batcher, m: MaterialLib, x: number, z: number, h: number, rnd: Rand): void {
  rod(b, m.wood, 0.2, 0.12, new THREE.Vector3(x, -0.1, z), new THREE.Vector3(x, h, z), 7)
  // 两个分叉
  for (const s of [-1, 1]) {
    rod(
      b,
      m.wood,
      0.1,
      0.055,
      new THREE.Vector3(x, h * 0.7, z),
      new THREE.Vector3(x + s * 0.55, h + 0.3, z + s * 0.28),
      6,
    )
  }
  // 树冠：压得很扁的一团
  b.add(
    new THREE.SphereGeometry(1, 8, 6),
    m.leaf,
    new THREE.Matrix4().makeScale(1.5, 0.8, 1.4).setPosition(x, h + 0.5, z),
  )
  // 垂下来的枝条，越长越细
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rnd() * 0.35
    const r0 = 0.45 + rnd() * 0.6
    const sx = x + Math.cos(a) * r0
    const sz = z + Math.sin(a) * r0
    const yTop = h + 0.85 - rnd() * 0.5
    const len = 1.5 + rnd() * 1.3
    rod(
      b,
      m.leaf2,
      0.05,
      0.012,
      new THREE.Vector3(sx, yTop, sz),
      new THREE.Vector3(sx + Math.cos(a) * len * 0.5, yTop - len, sz + Math.sin(a) * len * 0.5),
      5,
    )
  }
}

/** 一根芦苇：细杆 + 顶上一个穗 */
function reed(b: Batcher, m: MaterialLib, x: number, z: number, h: number): void {
  rod(b, m.leaf2, 0.022, 0.011, new THREE.Vector3(x, -0.2, z), new THREE.Vector3(x + 0.06, h, z + 0.05), 4)
  rod(
    b,
    m.straw,
    0.048,
    0.006,
    new THREE.Vector3(x + 0.06, h, z + 0.05),
    new THREE.Vector3(x + 0.07, h + 0.26, z + 0.06),
    4,
  )
}

function buildPond(b: Batcher, m: MaterialLib): void {
  const { x, z, rx, rz } = VILLAGE.pond
  const rnd = mulberry32(19980712)

  /**
   * 水面。
   *
   * 地面在 ground.ts 里是一整块 460×460、位于 y=-0.03 的平面，中间没有开洞，
   * 这里也没权限去改它——水面要是真沉到地面以下，从哪个看都只会看见土。
   * 所以改成「贴着地面放水，靠外面一圈土堤把坑做出来」：
   * 站在岸边，眼睛读到的是往下一米才到的那片水。
   */
  const WATER_Y = -0.012
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x3f5a63,
    roughness: 0.08,
    metalness: 0.3,
    envMapIntensity: 1.6,
  })
  const water = new THREE.CircleGeometry(1, 56)
  b.add(
    water,
    waterMat,
    M(x, WATER_Y, z)
      .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
      .multiply(new THREE.Matrix4().makeScale(rx * 1.02, rz * 1.02, 1)),
  )

  // 坑壁：从水边升到土堤
  b.add(bankRing(rx, rz, 1.1, 0.26, 0.97, 0.0), m.dirt, M(x, 0, z))
  // 堤外：缓坡落回地面
  b.add(bankRing(rx, rz, 1.33, 0.004, 1.1, 0.26), m.dirt, M(x, 0, z))

  // 岸边三棵柳树：[角度, 离坑心的半径系数]
  const willows: Array<[number, number]> = [
    [0.55, 1.52],
    [2.75, 1.6],
    [4.35, 1.5],
  ]
  for (const [a, k] of willows) {
    willow(b, m, x + Math.cos(a) * rx * k, z + Math.sin(a) * rz * k, 2.4 + rnd() * 0.4, rnd)
  }

  // 水里的芦苇：东一撮西一撮，别排成圈
  const reeds: Array<[number, number, number]> = [
    [0.4, 0.72, 1.45],
    [0.75, 0.55, 1.7],
    [2.1, 0.8, 1.3],
    [2.35, 0.62, 1.6],
    [2.7, 0.75, 1.4],
    [3.9, 0.58, 1.55],
    [4.2, 0.78, 1.35],
    [4.45, 0.66, 1.6],
  ]
  for (const [a, k, h] of reeds) {
    reed(b, m, x + Math.cos(a) * rx * k, z + Math.sin(a) * rz * k, h)
  }

  // 岸边一块洗衣服的青石板，一头探到水面上
  {
    const a = 5.35
    const sx = x + Math.cos(a) * rx * 1.02
    const sz = z + Math.sin(a) * rz * 1.02
    b.add(new THREE.BoxGeometry(1.0, 0.1, 0.62), m.stone, at(sx, 0.12, sz, 0.02, 1.0, 0.06))
    // 两块垫脚的石头
    b.box(0.26, 0.16, 0.24, m.stone, sx - 0.3, 0.08, sz + 0.16, 0.4)
    b.box(0.24, 0.2, 0.22, m.stone, sx + 0.28, 0.1, sz - 0.1, -0.3)
  }
}

// ---------------------------------------------------------------- 村口大槐树

/** 一条长凳：一块木板 + 两条砖腿 */
function bench(b: Batcher, m: MaterialLib, x: number, z: number, ry: number): void {
  for (const u of [-0.62, 0.62]) {
    const [px, pz] = loc(x, z, ry, u, 0)
    b.box(0.24, 0.44, 0.3, m.brick, px, 0.22, pz, ry)
  }
  const [sx, sz] = loc(x, z, ry, 0, 0)
  b.box(1.72, 0.1, 0.36, m.wood, sx, 0.49, sz, ry)
}

function buildBigTree(b: Batcher, m: MaterialLib, cols: LandmarkCollider[]): void {
  const { x, z } = VILLAGE.tree

  // 主干
  rod(b, m.wood, 0.62, 0.48, new THREE.Vector3(x, -0.4, z), new THREE.Vector3(x, 4.6, z), 14)

  // 三道根，从树干里斜插进土
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.6
    rod(
      b,
      m.wood,
      0.22,
      0.05,
      new THREE.Vector3(x + Math.cos(a) * 0.34, 1.0, z + Math.sin(a) * 0.34),
      new THREE.Vector3(x + Math.cos(a) * 1.3, -0.06, z + Math.sin(a) * 1.3),
      6,
    )
  }

  // 三根主枝，往上再往外分
  const forks: Array<[number, number, number]> = [
    [-2.5, 7.1, -1.2],
    [2.3, 7.4, 0.9],
    [0.3, 7.9, -2.6],
  ]
  for (const [ex, ey, ez] of forks) {
    rod(b, m.wood, 0.34, 0.17, new THREE.Vector3(x, 4.2, z), new THREE.Vector3(x + ex, ey, z + ez), 7)
  }

  // 树冠：八个大小不一的叶球，凑出九米来宽
  const crown: Array<[number, number, number, number]> = [
    [0, 7.4, 0, 2.3],
    [-2.3, 6.9, -1.0, 1.8],
    [2.2, 7.0, 0.6, 1.85],
    [0.5, 8.2, -0.4, 1.55],
    [-1.1, 8.0, 1.6, 1.4],
    [1.3, 6.4, -1.9, 1.5],
    [-2.7, 7.9, 1.1, 1.3],
    [2.5, 8.1, -1.3, 1.35],
  ]
  for (let i = 0; i < crown.length; i++) {
    const [dx, dy, dz, r] = crown[i]
    b.add(new THREE.SphereGeometry(r, 9, 6), i % 2 === 0 ? m.leaf : m.leaf2, M(x + dx, dy, z + dz))
  }

  // 树下的石碾子（碾盘 + 木轴 + 推杆）
  {
    const mx = x + 3.6
    const mz = z + 1.0
    b.cyl(0.95, 0.98, 0.2, 20, m.stone, mx, 0.1, mz)
    b.cyl(0.085, 0.085, 1.05, 8, m.wood, mx, 0.7, mz)
    rod(
      b,
      m.wood,
      0.055,
      0.045,
      new THREE.Vector3(mx, 0.95, mz),
      new THREE.Vector3(mx + 1.85, 1.2, mz + 0.55),
      6,
    )
  }

  // 三条长凳，围着树坐
  const benches: Array<[number, number]> = [
    [2.05, 3.7],
    [3.5, 3.9],
    [5.0, 3.6],
  ]
  for (const [a, r] of benches) {
    bench(b, m, x + Math.cos(a) * r, z + Math.sin(a) * r, a + Math.PI / 2)
  }

  // 树根处一块半埋的石头（夏天孩子坐上去凉）
  b.add(new THREE.IcosahedronGeometry(0.38, 0), m.stone, at(x - 0.85, 0.12, z + 0.55, 0.4, 0.9, 0.3))

  cols.push({ minX: x - 0.85, maxX: x + 0.85, minZ: z - 0.85, maxZ: z + 0.85 })
}

// ---------------------------------------------------------------- 机井房

function buildWellHouse(b: Batcher, m: MaterialLib, cols: LandmarkCollider[]): void {
  const { x, z } = VILLAGE.kiln
  const W = 4
  const D = 4
  const H = 2.3
  const xW = x - W / 2
  const xE = x + W / 2
  const zN = z - D / 2
  const zS = z + D / 2
  const DOOR_W = 0.95
  const DOOR_H = 1.85

  // 西面留门洞：两边各一段墙 + 门洞上面一段过梁墙
  const sideW = (D - DOOR_W) / 2
  const west = new THREE.Matrix4().makeRotationY(-Math.PI / 2)
  b.add(wallGeo(sideW, H), m.brick, west.clone().premultiply(M(xW, H / 2, z - DOOR_W / 2 - sideW / 2)))
  b.add(wallGeo(sideW, H), m.brick, west.clone().premultiply(M(xW, H / 2, z + DOOR_W / 2 + sideW / 2)))
  b.add(
    wallGeo(DOOR_W, H - DOOR_H),
    m.brick,
    west.clone().premultiply(M(xW, DOOR_H + (H - DOOR_H) / 2, z)),
  )
  // 其余三面
  b.add(
    wallGeo(D, H),
    m.brick,
    new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(M(xE, H / 2, z)),
  )
  b.add(
    wallGeo(W, H),
    m.brick,
    new THREE.Matrix4().makeRotationY(Math.PI).premultiply(M(x, H / 2, zN)),
  )
  b.add(wallGeo(W, H), m.brick, M(x, H / 2, zS))

  // 四个墙角
  for (const cx of [xW, xE]) {
    for (const cz of [zN, zS]) b.box(0.26, H, 0.26, m.brick, cx, H / 2, cz)
  }

  // 屋里是一团黑——门洞开着，看见的应该是深得看不见的暗
  b.box(W - 0.36, H - 0.12, D - 0.36, m.dark, x, (H - 0.12) / 2, z)

  // 平顶：一块水泥板 + 一圈矮砖压顶
  b.box(W + 0.5, 0.16, D + 0.5, m.stone, x, H + 0.08, z)
  b.box(W + 0.5, 0.12, 0.12, m.brick, x, H + 0.22, zN - 0.19)
  b.box(W + 0.5, 0.12, 0.12, m.brick, x, H + 0.22, zS + 0.19)
  b.box(0.12, 0.12, D + 0.5, m.brick, xW - 0.19, H + 0.22, z)
  b.box(0.12, 0.12, D + 0.5, m.brick, xE + 0.19, H + 0.22, z)

  // 门框 + 一扇往里倒着的破木门
  b.box(0.12, 1.9, 0.1, m.wood, xW + 0.02, 0.95, z - DOOR_W / 2)
  b.box(0.12, 1.9, 0.1, m.wood, xW + 0.02, 0.95, z + DOOR_W / 2)
  b.box(0.12, 0.12, DOOR_W + 0.2, m.wood, xW + 0.02, 1.9, z)
  b.box(0.06, 1.78, 0.9, m.wood, xW + 0.42, 0.89, z - 0.22, -0.95)

  // 旁边立着的一根水泥管
  b.cyl(0.46, 0.46, 1.25, 16, m.stone, x - 3.1, 0.63, z + 2.4)
  b.cyl(0.36, 0.36, 0.05, 16, m.dark, x - 3.1, 1.27, z + 2.4)

  // 地上的井口：一个黑洞 + 一圈砖
  b.cyl(0.62, 0.62, 0.05, 16, m.dark, x + 3.0, 0.025, z - 2.4)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    b.box(0.24, 0.18, 0.16, m.brick, x + 3.0 + Math.cos(a) * 0.72, 0.09, z - 2.4 + Math.sin(a) * 0.72, a)
  }

  cols.push({ minX: xW - 0.25, maxX: xE + 0.25, minZ: zN - 0.25, maxZ: zS + 0.25 })
}

// ---------------------------------------------------------------- 入口

/**
 * 建出全部地标。
 *
 * 碰撞体只给「人真的会撞上去」的大家伙：小卖部、机井房、大槐树的树干，
 * 外加每一个麦秸垛。柳树、长凳、石碾子这些不给碰撞——
 * 玩家胶囊半径 0.28 米，给细碎东西加碰撞只会让人在空地上莫名卡住。
 */
export function buildLandmarks(): { group: THREE.Group; colliders: LandmarkCollider[] } {
  const group = new THREE.Group()
  group.name = 'landmarks'

  const m = getMaterials()
  const b = new Batcher()
  const colliders: LandmarkCollider[] = []

  buildYard(b, m, colliders)
  buildShop(b, m, colliders)
  buildPond(b, m)
  buildBigTree(b, m, colliders)
  buildWellHouse(b, m, colliders)

  // 合并所有静态几何：每个材质一个 mesh，投影和接收阴影都打开
  b.build(group, true, true)

  return { group, colliders }
}
