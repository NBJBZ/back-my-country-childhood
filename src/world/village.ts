/**
 * 村里的民居群（邻居家）。
 *
 * 为什么单开一个文件、不复用 courtyard.ts：
 * 玩家家的院子是「主舞台」，可以精雕细琢；而九户邻居只是背景，
 * 必须在面数和 draw call 上收敛。所以这里用一套简化模板 + 固定种子的随机微调，
 * 让九户人家「看得出不是一家」的同时，把每户压到 4000 面以内。
 *
 * 局部坐标约定：每户先在「院门朝 +Z」的局部系里搭好，
 * 再由外层的 Group 整体旋转到朝路的方向。
 * 好处是门朝东还是朝西只改一个旋转角，布局代码只有一份，不会写岔。
 *
 * 世界系沿用 layout.ts：x 东、z 南、y 上；院子中心取 VILLAGE.houses 里的 x/z。
 */
import * as THREE from 'three'
import { VILLAGE } from './layout'
import { Batcher, TR, gableRoofGeo, wallGeo } from './build'
import { getMaterials, type MaterialLib } from './materials'

/** 给主循环做距离裁剪用的矩形碰撞体（只覆盖房子主体，不含院墙） */
export interface HouseCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** 每户院子的尺寸与主要构件的固定参数（米） */
const YARD_W = 13
const YARD_D = 15
const WALL_T = 0.3
const GATE_W = 2.6
const MAIN_D = 5.5
const MAIN_EAVE = 3.0
const WING_W = 3.2
const WING_D = 5
const WING_EAVE = 2.4

/** 固定种子：九户的差异每次运行都完全一样，截图、联调才有可比性 */
const SEED = 20260601

/**
 * mulberry32：32 位状态的伪随机，够均匀、够便宜，重要的是「可复现」。
 * 用 Math.random 的话每次刷新房子的宽窄都变，测面数就没意义了。
 */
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

/** 平铺类贴图按米缩放 UV，砖和土的颗粒才不会随墙面大小被拉长 */
function scaleUV(g: THREE.BufferGeometry, s: number) {
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s, uv.getY(i) * s)
}

/** 水平铺地用的矩阵：先绕 X 转平，再平移到目标高度 */
function flatMatrix(x: number, y: number, z: number) {
  return new THREE.Matrix4()
    .makeTranslation(x, y, z)
    .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
}

interface HouseParts {
  group: THREE.Group
  colliders: HouseCollider[]
}

/**
 * 搭一户人家。
 * index 只用来命名和站位，随机差异全部来自传入的 rand（全村的同一个流），
 * 这样九户的随机值不会撞在一起（比如「全是厢房在东」）。
 */
function buildHouse(
  index: number,
  spec: { x: number; z: number; side: number },
  rand: () => number,
  mats: MaterialLib,
): HouseParts {
  const { brick, roof, wood, stone, dark, glass, leaf, leaf2, dirt, path } = mats

  // 随机量先一次性取完，后面不再按分支去取。
  // 原因：一旦某个 if 里少取一次，后面的序列就会整体错位，房屋的差异会变得不规律。
  const wallH = 2.0 + rand() * 0.4
  const mainW = 9 + rand() * 2
  const roofH = 1.4 + rand() * 0.3
  const wingSide = rand() < 0.5 ? -1 : 1
  const treeX = -wingSide * (2.8 + rand() * 1.2)
  const treeZ = -0.4 + rand() * 3.0
  const vatX = -wingSide * (2.0 + rand() * 1.4)
  const vatZ = 4.2 + rand() * 1.6
  const lean = rand() * 0.3

  const b = new Batcher()
  const colliders: HouseCollider[] = []

  const box = (
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    ry = 0,
  ) => b.box(w, h, d, mat, x, y, z, ry)

  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) =>
    b.add(geo, mat, TR(x, y, z, ry))

  // ---- 院子地面 ----
  // 抬 3 厘米，避免和村子地面贴太近打架闪面
  {
    const g = new THREE.PlaneGeometry(YARD_W - 0.5, YARD_D - 0.5)
    scaleUV(g, 7)
    b.add(g, dirt, flatMatrix(0, 0.03, 0))
  }
  // ---- 从门楼到正房门口的那条砖路 ----
  {
    // 长度按「门洞内沿到正房台基前」算，多出来的部分会藏在房子底下，没必要
    const g = new THREE.PlaneGeometry(1.0, 9.0)
    scaleUV(g, 0.5)
    b.add(g, path, flatMatrix(0, 0.05, 2.85))
  }

  // ---- 院墙 ----
  // 墙的中心线往里缩半个墙厚，保证整户刚好占满 13×15，不会压到邻家和巷子
  const halfW = YARD_W / 2 - WALL_T / 2
  const halfD = YARD_D / 2 - WALL_T / 2
  const gateZ = halfD
  {
    box(YARD_W - WALL_T, wallH, WALL_T, brick, 0, wallH / 2, -halfD) // 北（里侧）
    box(WALL_T, wallH, YARD_D - WALL_T, brick, -halfW, wallH / 2, 0) // 西
    box(WALL_T, wallH, YARD_D - WALL_T, brick, halfW, wallH / 2, 0) // 东
    // 临街那面留门洞：左右两段，门洞宽度固定 2.6
    const segW = halfW - GATE_W / 2
    box(segW, wallH, WALL_T, brick, -(GATE_W / 2 + segW / 2), wallH / 2, gateZ)
    box(segW, wallH, WALL_T, brick, GATE_W / 2 + segW / 2, wallH / 2, gateZ)

    // 墙顶压一道砖线：远景里墙是连续的色块，没有这道边 UV 会糊掉
    const capH = 0.1
    box(YARD_W, capH, WALL_T + 0.14, stone, 0, wallH + capH / 2, -halfD)
    box(WALL_T + 0.14, capH, YARD_D, stone, -halfW, wallH + capH / 2, 0)
    box(WALL_T + 0.14, capH, YARD_D, stone, halfW, wallH + capH / 2, 0)
  }

  // ---- 门楼 ----
  {
    const gateH = Math.max(wallH, 2.5)
    // 两根门垛卡住 2.6 的门洞
    box(0.4, gateH, 0.46, brick, -(GATE_W / 2 + 0.2), gateH / 2, gateZ)
    box(0.4, gateH, 0.46, brick, GATE_W / 2 + 0.2, gateH / 2, gateZ)
    // 门洞上方补一段砖：院墙比门楼矮，这里不留死缝，
    // 否则仰头能穿过屋顶背面看到院子（背面被剔除，会露出一道亮缝）
    box(GATE_W, gateH - wallH, WALL_T, brick, 0, wallH + (gateH - wallH) / 2, gateZ)
    // 小额枋：门洞上方一条木色梁，给洞口压出阴影，门楼才「有体积」
    box(GATE_W + 0.9, 0.24, 0.3, wood, 0, gateH - 0.16, gateZ)
    // 小坡顶（脊沿 X，也就是顺着街面）
    put(gableRoofGeo(GATE_W + 2.0, 1.6, 0.5 + lean), roof, 0, gateH, gateZ)
  }

  // ---- 门外两级台阶 ----
  {
    box(GATE_W + 0.9, 0.14, 0.36, stone, 0, 0.07, gateZ + 0.5)
    box(GATE_W + 0.2, 0.14, 0.3, stone, 0, 0.2, gateZ + 0.22)
  }

  // ---- 正房 ----
  {
    const W = mainW
    const cz = -(YARD_D / 2 - MAIN_D / 2 - 0.35) // 北墙里侧留 0.35 的下水沟
    const baseH = 0.3
    const fz = cz + MAIN_D / 2 // 正面（朝院）墙的位置

    // 台基
    box(W + 0.5, baseH, MAIN_D + 0.5, brick, 0, baseH / 2, cz)
    // 四面板墙：正面、背面、两端山墙
    put(wallGeo(W, MAIN_EAVE), brick, 0, MAIN_EAVE / 2 + baseH, fz)
    put(wallGeo(W, MAIN_EAVE), brick, 0, MAIN_EAVE / 2 + baseH, cz - MAIN_D / 2, Math.PI)
    put(wallGeo(MAIN_D, MAIN_EAVE), brick, -W / 2, MAIN_EAVE / 2 + baseH, cz, -Math.PI / 2)
    put(wallGeo(MAIN_D, MAIN_EAVE), brick, W / 2, MAIN_EAVE / 2 + baseH, cz, Math.PI / 2)

    // 双坡屋顶（脊沿局部 X，转到世界后就是顺着街道南北向）
    const eaveY = MAIN_EAVE + baseH
    put(gableRoofGeo(W + 0.7, MAIN_D + 0.8, roofH), roof, 0, eaveY, cz)
    // 屋脊 + 前檐口，这两条线是远景里房子「硬朗」的来源
    box(W + 0.8, 0.16, 0.3, roof, 0, eaveY + roofH + 0.07, cz)
    box(W + 1.0, 0.12, 0.44, roof, 0, eaveY - 0.02, fz + 0.22)

    // 一门两窗：远景根本看不清窗棂，所以做「玻璃 + 四边框 + 窗台」四层就够
    box(1.1, 2.1, 0.1, wood, 0, baseH + 1.05, fz + 0.05)
    const winY = baseH + 1.75
    for (const wx of [-(W / 2 - 2.0), W / 2 - 2.0]) {
      const ww = 1.2
      const wh = 1.1
      box(ww - 0.12, wh - 0.12, 0.03, glass, wx, winY, fz + 0.02)
      box(ww, 0.1, 0.12, wood, wx, winY + wh / 2 - 0.05, fz + 0.06)
      box(ww, 0.1, 0.12, wood, wx, winY - wh / 2 + 0.05, fz + 0.06)
      box(0.1, wh, 0.12, wood, wx - ww / 2 + 0.05, winY, fz + 0.06)
      box(0.1, wh, 0.12, wood, wx + ww / 2 - 0.05, winY, fz + 0.06)
      box(ww + 0.24, 0.08, 0.2, stone, wx, winY - wh / 2 - 0.06, fz + 0.08)
    }

    // 烟囱：顶要高出屋脊，否则从街上看就是一截「埋」在瓦里的砖
    box(0.45, roofH + 0.85, 0.45, brick, W / 2 - 1.5, eaveY + (roofH + 0.85) / 2, cz - 1.0)

    // 碰撞体只给主体（外扩 0.3 是台基的边），院墙不给，免得玩家贴着墙走被卡
    colliders.push({
      minX: -W / 2 - 0.35,
      maxX: W / 2 + 0.35,
      minZ: cz - MAIN_D / 2 - 0.35,
      maxZ: cz + MAIN_D / 2 + 0.35,
    })
  }

  // ---- 厢房 ----
  {
    const wz = 1.2
    const wx = wingSide * (YARD_W / 2 - 0.4 - WING_W / 2)
    const baseH = 0.25
    // 正面朝向院子中央，所以墙的法线要指向 -wingSide
    const faceRy = wingSide === 1 ? -Math.PI / 2 : Math.PI / 2

    box(WING_W + 0.4, baseH, WING_D + 0.4, brick, wx, baseH / 2, wz)
    put(wallGeo(WING_D, WING_EAVE), brick, wx - wingSide * (WING_W / 2), WING_EAVE / 2 + baseH, wz, faceRy)
    put(wallGeo(WING_D, WING_EAVE), brick, wx + wingSide * (WING_W / 2), WING_EAVE / 2 + baseH, wz, -faceRy)
    put(wallGeo(WING_W, WING_EAVE), brick, wx, WING_EAVE / 2 + baseH, wz - WING_D / 2, Math.PI)
    put(wallGeo(WING_W, WING_EAVE), brick, wx, WING_EAVE / 2 + baseH, wz + WING_D / 2)

    // 厢房的脊顺着进深（局部 Z），所以要转 90 度
    const eaveY = WING_EAVE + baseH
    put(gableRoofGeo(WING_D + 0.7, WING_W + 0.7, 1.0), roof, wx, eaveY, wz, Math.PI / 2)

    // 门开在正面靠南那头
    const fx = wx - wingSide * (WING_W / 2 + 0.03)
    box(0.07, 1.9, 0.95, wood, fx, baseH + 0.95, wz + 1.0)
    // 一扇小窗
    box(0.05, 0.8, 0.9, glass, fx, baseH + 1.5, wz - 1.2)

    colliders.push({
      minX: wx - WING_W / 2 - 0.3,
      maxX: wx + WING_W / 2 + 0.3,
      minZ: wz - WING_D / 2 - 0.3,
      maxZ: wz + WING_D / 2 + 0.3,
    })
  }

  // ---- 院子里的树 ----
  // 放在厢房对面，既有树荫又不会挡住院子中间那块空地和晾衣绳的位置
  {
    b.cyl(0.14, 0.26, 2.2, 7, wood, treeX, 1.1, treeZ)
    const blobs: [number, number, number, number, THREE.Material][] = [
      [0, 2.65, 0, 1.05, leaf],
      [0.62, 2.95, 0.32, 0.8, leaf2],
      [-0.55, 3.05, -0.28, 0.85, leaf],
      [0.1, 3.55, -0.35, 0.65, leaf2],
    ]
    for (const [ox, oy, oz, r, mat] of blobs) {
      b.add(new THREE.IcosahedronGeometry(r, 0), mat, TR(treeX + ox, oy, treeZ + oz))
    }
    // 两根伸出来的枝：剪影上有个缺口，树才不像棒棒糖
    for (let i = 0; i < 2; i++) {
      const a = (i / 2) * Math.PI + 0.6
      b.add(
        new THREE.CylinderGeometry(0.04, 0.07, 1.3, 5),
        wood,
        new THREE.Matrix4()
          .makeTranslation(treeX + Math.cos(a) * 0.5, 2.4, treeZ + Math.sin(a) * 0.5)
          .multiply(new THREE.Matrix4().makeRotationZ(0.55))
          .multiply(new THREE.Matrix4().makeRotationY(-a)),
      )
    }
  }

  // ---- 水缸 ----
  {
    b.cyl(0.42, 0.34, 0.85, 12, dark, vatX, 0.42, vatZ)
    b.cyl(0.45, 0.45, 0.07, 12, dark, vatX, 0.85, vatZ)
  }

  // ---- 柴火垛 ----
  // 靠东（或西）院墙码着，几层一层层收窄，和真柴垛的断面一致
  {
    const fx = wingSide * (YARD_W / 2 - 1.15)
    for (let i = 0; i < 5; i++) {
      const w = 1.6 - i * 0.16
      box(w, 0.18, 0.75, wood, fx, 0.19 + i * 0.19, 5.4, (i % 2 ? 1 : -1) * 0.05)
    }
  }

  // ---- 组装 ----
  // 每户单独一个 Group：主循环按 userData 的中心点做距离隐藏，整户一起进出
  const group = new THREE.Group()
  group.name = `house-${index}`
  group.position.set(spec.x, 0, spec.z)
  // side = -1 是路西（门朝东）：局部 +Z 要转到世界 +X，所以转 +90 度
  const ry = spec.side === -1 ? Math.PI / 2 : -Math.PI / 2
  group.rotation.y = ry
  group.userData.cx = spec.x
  group.userData.cz = spec.z

  b.build(group, true, true)

  // 局部 AABB 转到世界 AABB：正好是 90 度的整数倍旋转，四个角取极值即可
  const cs = Math.cos(ry)
  const sn = Math.sin(ry)
  const worldColliders: HouseCollider[] = []
  for (const c of colliders) {
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    const corners: [number, number][] = [
      [c.minX, c.minZ],
      [c.minX, c.maxZ],
      [c.maxX, c.minZ],
      [c.maxX, c.maxZ],
    ]
    for (const [lx, lz] of corners) {
      const wx = spec.x + lx * cs + lz * sn
      const wz = spec.z - lx * sn + lz * cs
      minX = Math.min(minX, wx)
      maxX = Math.max(maxX, wx)
      minZ = Math.min(minZ, wz)
      maxZ = Math.max(maxZ, wz)
    }
    worldColliders.push({ minX, maxX, minZ, maxZ })
  }

  return { group, colliders: worldColliders }
}

/**
 * 生成全村民居。
 * 返回一个总 Group 和全部房子的碰撞体（每户 2 个：正房 + 厢房）。
 * 每户的 Group 名字是 `house-<index>`，主循环按名字/ userData 做 LOD 与距离隐藏。
 */
export function buildVillage(): { group: THREE.Group; colliders: HouseCollider[] } {
  const root = new THREE.Group()
  root.name = 'village'

  const mats = getMaterials()
  // 全村共用一条随机流：种子固定，九户的差异稳定可复现
  const rand = mulberry32(SEED)
  const colliders: HouseCollider[] = []

  for (let i = 0; i < VILLAGE.houses.length; i++) {
    const spec = VILLAGE.houses[i]
    const { group, colliders: cs } = buildHouse(i, spec, rand, mats)
    root.add(group)
    for (const c of cs) colliders.push(c)
  }

  return { group: root, colliders }
}
