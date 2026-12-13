/**
 * 院子里的生活道具。
 *
 * 为什么单独一个文件：courtyard.ts 是院子的「骨」（墙、房、门、树），
 * 这里的是「肉」——坛子、水桶、扫帚、门帘。骨一锤定音，肉却要反复挪位置、
 * 试比例，混在一起改起来太吵。
 *
 * 这一组东西真正要解决的是「这院子有人住」：一个腌菜坛子的肚子鼓在哪、
 * 扫帚苗往哪边散、门帘被风吹起来多少，比任何贴图都更能说清年代和日子。
 *
 * 合批策略：除门帘（要做顶点风摆，必须单独一片）之外全部走 Batcher，
 * 最终按材质合并成十来次 draw call。
 */
import * as THREE from 'three'
import { Batcher, M, RY, TR } from './build'
import { getMaterials, makeSway, type MaterialLib } from './materials'

export interface PropCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

type Rand = () => number

/**
 * 固定种子的伪随机。
 *
 * 道具上的「随手感」（坛子歪一点、玉米棒错开一点、扫帚苗散一点）必须可复现：
 * 否则每次刷新场景毛刺都不一样，调位置的时候根本判断不出是自己挪错了还是随机数变了。
 */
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

/** 先绕自身 Z、X、Y 转，再平移到 (x, y, z)。绕自身原点转，倒下的东西才不会浮空。 */
function at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  return TR(x, y, z, ry).multiply(RX(rx)).multiply(RZ(rz))
}

// ---------------------------------------------------------------- 通用造型

/**
 * 坛子的剖面。
 *
 * 用 LatheGeometry 而不是「几段圆柱叠起来」：坛子好看与否全在那条肚子鼓出来的
 * 曲线上，而剖面点表是描述一条曲线最便宜的办法（12 段一圈，一个坛子才 144 个面）。
 * 剖面从 y = 0 往上写，这样整只坛子可以绕底面旋转——歪一点也是站在地上歪，不会翘脚。
 */
function jarProfile(r: number, h: number): THREE.BufferGeometry {
  // [半径系数, 高度系数]
  const pts: Array<[number, number]> = [
    [0.42, 0.0],
    [0.64, 0.07],
    [0.9, 0.3],
    [0.99, 0.55],
    [0.86, 0.8],
    [0.6, 0.94],
    [0.64, 1.0],
  ]
  return new THREE.LatheGeometry(
    pts.map(([pr, py]) => new THREE.Vector2(r * pr, h * py)),
    12,
  )
}

// ---------------------------------------------------------------- 北墙根：腌菜坛子

/**
 * 一口腌菜坛子：肚子 + 盘出去的口沿 + 扣着的碗盖。
 *
 * 盖一定要有——北方院子里腌萝卜的坛子都盖着碗再压块砖，
 * 光秃秃一个开口的罐子看着像垃圾桶。
 */
function pickleJar(
  b: Batcher,
  m: MaterialLib,
  x: number,
  z: number,
  r: number,
  h: number,
  tilt: number,
): void {
  // 沉 1.5 厘米：泥地里的坛子不会是严丝合缝摆在平面上的
  const t = at(x, -0.015, z, 0, 0, tilt)

  b.add(jarProfile(r, h), m.terracotta, t)

  // 口沿：比脖子宽出来一圈，坛口才不像一截水管
  const rim = new THREE.CylinderGeometry(r * 0.76, r * 0.62, 0.05, 12)
  rim.translate(0, h + 0.012, 0)
  b.add(rim, m.terracotta, t)

  // 碗形的盖：半球压扁，半径比口略小，扣上去刚好卡住
  const lid = new THREE.SphereGeometry(r * 0.68, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2)
  lid.scale(1, 0.58, 1)
  lid.translate(0, h + 0.035, 0)
  b.add(lid, m.terracotta, t)
}

/** 小陶罐：比坛子瘦，敞口，用来装盐、装酱、临时泡点豆子 */
function clayPot(
  b: Batcher,
  m: MaterialLib,
  x: number,
  z: number,
  r: number,
  h: number,
  tilt: number,
): void {
  const t = at(x, -0.01, z, 0, 0, tilt)
  b.add(jarProfile(r, h), m.terracotta, t)
  const rim = new THREE.CylinderGeometry(r * 0.88, r * 0.62, 0.035, 10)
  rim.translate(0, h, 0)
  b.add(rim, m.terracotta, t)
}

function northWallJars(b: Batcher, m: MaterialLib, colliders: PropCollider[]): void {
  // 正房台基的外沿在 z = -3.7（房子正面 -4，台基外挑 0.3）。
  // 坛子中心取 -3.40 ~ -3.46，最大半径 0.28，后背刚好蹭到台基根部：
  // 看着是「靠着墙根放的一排」，又不会有一半陷进台基里。
  // 三个大小不一，中间那个略歪——院子里没有两只摆得一样正的坛子。
  const specs: Array<[number, number, number, number, number]> = [
    // x, z, 半径, 高, 歪斜
    [-4.72, -3.46, 0.27, 0.6, 0],
    [-4.06, -3.4, 0.22, 0.48, 0],
    [-3.5, -3.47, 0.18, 0.4, 0.07],
  ]
  for (const [x, z, r, h, tilt] of specs) {
    pickleJar(b, m, x, z, r, h, tilt)
    // 碰撞按坛身最大半径给，稍微放大 2 厘米，玩家不会贴着壁穿进去
    colliders.push({ minX: x - r - 0.02, maxX: x + r + 0.02, minZ: z - r - 0.02, maxZ: z + r + 0.02 })
  }

  // 两个小罐子蹲在坛子东边、靠门那一头，挡不着走道
  clayPot(b, m, -2.98, -3.36, 0.14, 0.24, 0)
  clayPot(b, m, -2.64, -3.43, 0.11, 0.19, 0.06)
}

// ---------------------------------------------------------------- 西侧：铁锹、扫帚

/**
 * 铁锹：斜靠在柴火垛的南面上。
 *
 * 所有零件先在「柄底为原点、柄朝 +Y」的局部坐标里做好，最后套一个矩阵——
 * 这样斜度只改一个数，柄、铲头、踏肩永远是一起动的，不会散架。
 */
function shovel(b: Batcher, m: MaterialLib, x: number, z: number): void {
  // 绕 X 负角：顶端朝 -Z 倒过去，正好搭在柴火垛上
  const t = at(x, 0, z, -0.3, 0, 0)

  const shaft = new THREE.CylinderGeometry(0.017, 0.022, 1.36, 6)
  shaft.translate(0, 0.7, 0)
  b.add(shaft, m.wood, t)

  // 铲头：一块薄铁板，稍微前倾一点就有「铁皮弯过来」的意思
  const blade = new THREE.BoxGeometry(0.2, 0.3, 0.02)
  blade.rotateX(-0.12)
  blade.translate(0, 0.15, 0.022)
  b.add(blade, m.metal, t)

  // 踏肩：锹头上沿翻出来的一道，踩脚的
  const step = new THREE.BoxGeometry(0.19, 0.02, 0.055)
  step.translate(0, 0.3, 0.035)
  b.add(step, m.metal, t)
}

/**
 * 扫帚：靠西墙斜放，扫帚苗朝下散开。
 *
 * 苗要「散」：一束苗捆得整整齐齐像根棍子，散一点才像用旧了的家什。
 * 每根苗绕自己的尖（捆扎点）转一个小角度，尖端不动、根部张开。
 */
function broom(b: Batcher, m: MaterialLib, x: number, z: number): void {
  // 绕 Z 正角：顶端朝 -X 倒，靠到西墙上
  const t = at(x, 0, z, 0, 0, 0.2)

  const shaft = new THREE.CylinderGeometry(0.014, 0.02, 1.0, 6)
  shaft.translate(0, 0.68, 0)
  b.add(shaft, m.wood, t)

  // 捆绳：把苗束在柄上的那一圈
  const tie = new THREE.CylinderGeometry(0.045, 0.038, 0.07, 8)
  tie.translate(0, 0.3, 0)
  b.add(tie, m.dark, t)

  const rnd = mulberry32(7)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rnd() * 0.4
    const spread = 0.06 + rnd() * 0.06
    const cone = new THREE.ConeGeometry(0.012, 0.34, 4)
    // 把尖挪到原点：绕尖转，根部张开
    cone.translate(0, -0.17, 0)
    cone.rotateZ(Math.cos(a) * spread)
    cone.rotateX(Math.sin(a) * spread)
    // 再挪回捆扎点的高度
    cone.translate(0, 0.34, 0)
    b.add(cone, i % 3 === 0 ? m.strawLight : m.straw, t)
  }
}

function westTools(b: Batcher, m: MaterialLib): void {
  // 柴火垛的南面在 z ≈ 0.93，铁锹底脚落在 1.38，柄自然搭在垛上
  shovel(b, m, -9.12, 1.38)
  // 扫帚摆在柴火垛南边的墙根，那里没人走
  broom(b, m, -10.42, 2.85)
}

// ---------------------------------------------------------------- 东侧：水桶、扁担

/**
 * 一只白铁皮水桶。
 *
 * 桶身做上大下小（0.19 → 0.14），这是铁皮桶的锥度；再加两道箍，
 * 光一个圆柱看着像个盆。倒扣的那只不做提手——真倒扣时提手是掖到一边的。
 */
function bucket(
  b: Batcher,
  m: MaterialLib,
  x: number,
  z: number,
  inverted: boolean,
  ry: number,
): void {
  const H = 0.3
  // 局部坐标：桶底在 y = 0。倒扣就把整只桶绕底翻过来，再抬到地面上
  const t = inverted
    ? M(x, H, z).multiply(RY(ry)).multiply(RX(Math.PI))
    : at(x, -0.01, z, 0, ry, 0)

  const body = new THREE.CylinderGeometry(0.19, 0.14, H, 14)
  body.translate(0, H / 2, 0)
  b.add(body, m.metal, t)

  // 两道箍：桶壁上被箍出的一圈凸起，是铁皮桶最好认的特征
  for (const hy of [0.05, 0.2]) {
    const rr = 0.14 + (0.19 - 0.14) * (hy / H)
    const hoop = new THREE.CylinderGeometry(rr + 0.006, rr + 0.006, 0.025, 14, 1, true)
    hoop.translate(0, hy, 0)
    b.add(hoop, m.metal, t)
  }

  if (!inverted) {
    // 提手：半圆铁丝，从桶沿跨过去
    const handle = new THREE.TorusGeometry(0.175, 0.008, 4, 12, Math.PI)
    handle.translate(0, H, 0)
    b.add(handle, m.metal, t)
  }
}

/**
 * 扁担：顺着东墙根躺着。
 *
 * 一头落地、一头搭在墙根的砖上，倾斜 0.16 弧度——一根完全水平的扁担
 * 看着像掉在地上，斜着才有「靠」的样子。两头各挂一个铁钩，钩和绳扣一起
 * 跟着扁担的斜度走，所以整根在局部坐标里做好再统一套矩阵。
 */
function shoulderPole(b: Batcher, m: MaterialLib, x: number, z0: number): void {
  const L = 2.2
  const t = M(x, 0.05, z0).multiply(RX(-0.16))

  const pole = new THREE.BoxGeometry(0.05, 0.05, L)
  pole.translate(0, 0, L / 2)
  b.add(pole, m.wood, t)

  for (const e of [0.13, L - 0.13]) {
    const knot = new THREE.CylinderGeometry(0.016, 0.016, 0.06, 5)
    knot.translate(0, -0.03, e)
    b.add(knot, m.dark, t)

    const hook = new THREE.TorusGeometry(0.055, 0.008, 4, 10)
    hook.translate(0, -0.085, e)
    b.add(hook, m.metal, t)
  }
}

function eastSideBuckets(b: Batcher, m: MaterialLib, colliders: PropCollider[]): void {
  // 水缸在 (4.4, 5.4)。立着的那只用于日常打水，倒扣的那只是空桶晾在一边
  bucket(b, m, 5.45, 4.72, false, 0.5)
  bucket(b, m, 3.52, 6.02, true, 0.2)

  const addBucketCollider = (x: number, z: number) =>
    colliders.push({ minX: x - 0.22, maxX: x + 0.22, minZ: z - 0.22, maxZ: z + 0.22 })
  addBucketCollider(5.45, 4.72)
  addBucketCollider(3.52, 6.02)

  // 扁担只从东厢房南边那段空墙开始躺，避开门洞和厢房
  shoulderPole(b, m, 10.62, 4.2)
}

// ---------------------------------------------------------------- 石桌周边：小马扎、蒲扇

/**
 * 小马扎：两片 X 形的腿 + 一条帆布面。
 *
 * 高度卡在 0.35——比石凳（0.42）矮一点，孩子坐着脚刚好沾地，
 * 坐上石桌旁边也不挡视线。四条腿按两条 X 形框排布，才是折叠凳的结构。
 */
function stool(b: Batcher, m: MaterialLib, x: number, z: number, ry: number): void {
  const t = at(x, 0, z, 0, ry, 0)

  for (const sx of [-0.14, 0.14]) {
    for (const sgn of [-1, 1]) {
      const leg = new THREE.BoxGeometry(0.026, 0.4, 0.026)
      leg.rotateX(sgn * 0.5)
      // 0.176 = 0.2 * cos(0.5)，腿脚正好踩到地
      leg.translate(sx, 0.176, 0)
      b.add(leg, m.wood, t)
    }
  }

  // 坐面：帆布，比木头软，坐着不硌
  const seat = new THREE.BoxGeometry(0.34, 0.014, 0.27)
  seat.translate(0, 0.355, 0)
  b.add(seat, m.fabric, t)

  // 坐面两侧压住帆布的木条
  for (const sz of [-0.095, 0.095]) {
    const rail = new THREE.BoxGeometry(0.36, 0.018, 0.03)
    rail.translate(0, 0.347, sz)
    b.add(rail, m.wood, t)
  }
}

/** 蒲扇：一片压扁的椭圆 + 竹柄，搁在石桌上，随时能抄起来扇两下 */
function palmFan(b: Batcher, m: MaterialLib, x: number, y: number, z: number, ry: number): void {
  // 微微歪一点：平得一丝不苟就不像随手放的了
  const t = at(x, y, z, 0, ry, -0.02)

  const blade = new THREE.CylinderGeometry(0.145, 0.145, 0.008, 18)
  blade.scale(1, 1, 1.35)
  b.add(blade, m.strawLight, t)

  // 扇边：草席裹出来的包边，有它轮廓才不是一片塑料
  const edge = new THREE.TorusGeometry(0.145, 0.006, 4, 18)
  edge.rotateX(Math.PI / 2)
  edge.scale(1, 1, 1.35)
  b.add(edge, m.straw, t)

  const grip = new THREE.BoxGeometry(0.028, 0.012, 0.16)
  grip.translate(0, 0, 0.17)
  b.add(grip, m.wood, t)
}

function stoneTableProps(b: Batcher, m: MaterialLib, colliders: PropCollider[]): void {
  // 石桌在 (-3.4, 2.2)，两张石凳在 ±0.95 的 x 上。
  // 马扎放在桌子的南北两头，避开石凳，也让桌子四边都有人坐的样子。
  stool(b, m, -2.12, 3.34, -0.55)
  stool(b, m, -4.56, 3.05, 0.62)
  colliders.push({ minX: -2.34, maxX: -1.9, minZ: 3.12, maxZ: 3.56 })
  colliders.push({ minX: -4.78, maxX: -4.34, minZ: 2.83, maxZ: 3.27 })

  // 桌面顶面 y = 0.77，扇子躺在上面
  palmFan(b, m, -3.24, 0.78, 2.06, 0.72)
}

// ---------------------------------------------------------------- 门楼：门帘、门灯、门槛石

/**
 * 门帘。
 *
 * 全场唯一不参与合批的物件：makeSway 是靠顶点位移做的风摆，
 * 合批之后位置数据被烘死、也没法单独给材质，所以它必须自己一片 mesh。
 * 平面要细分（8 × 14）——整块平板插值出来只会整体歪，看不出布在飘。
 */
function gateCurtain(group: THREE.Group, m: MaterialLib): void {
  const geo = new THREE.PlaneGeometry(1.4, 2.2, 8, 14)
  // 局部 y 抬到 0 ~ 2.2：风摆按顶点高度加权，帘根必须落在 y = 0 才不动
  geo.translate(0, 1.1, 0)

  const mat = makeSway(m.fabricBlue, 0.03, 0.9, 2.2)
  mat.side = THREE.DoubleSide // 进出院子两边都看得到，背面不能是空的

  const curtain = new THREE.Mesh(geo, mat)
  curtain.name = 'doorCurtain'
  // 门扇在 z = 11（厚 0.09），帘子挂在门内侧、贴着脸的位置
  curtain.position.set(0, 0.02, 10.905)
  curtain.castShadow = true
  curtain.receiveShadow = true
  group.add(curtain)
}

function gateDressing(group: THREE.Group, b: Batcher, m: MaterialLib): void {
  gateCurtain(group, m)

  // 挂帘的横杆：帘子得有个东西挑着，不然凭空悬着
  const rod = new THREE.CylinderGeometry(0.025, 0.025, 1.62, 8)
  rod.rotateZ(Math.PI / 2)
  rod.translate(0, 2.25, 10.9)
  b.add(rod, m.wood)

  // 门灯：一根电线吊下来，搪瓷灯罩，灯泡还亮着——
  // 傍晚四点的院子里，这一小点暖光是「家」的信号，值得单独开一个材质。
  const wire = new THREE.CylinderGeometry(0.006, 0.006, 0.42, 5)
  wire.translate(0, 2.74, 10.86)
  b.add(wire, m.dark)

  const shade = new THREE.CylinderGeometry(0.05, 0.135, 0.11, 12)
  shade.translate(0, 2.6, 10.86)
  b.add(shade, m.metal)

  // 唯一自己新建的材质：自发光灯泡。emissiveIntensity 给到 2.5，
  // 在 NeutralToneMapping 下刚好亮而不炸，白天也看得出是点着的。
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe9c0,
    emissive: 0xffc873,
    emissiveIntensity: 2.5,
    roughness: 0.35,
  })
  const bulb = new THREE.SphereGeometry(0.05, 10, 8)
  bulb.translate(0, 2.535, 10.86)
  b.add(bulb, bulbMat)

  // 门槛外的踏脚石：雨天进门先在这一块上蹭鞋。
  // 门楼本身已经有一道木门槛（z = 11），这块石头垫在它外侧，是加出来的。
  const step = new THREE.BoxGeometry(2.6, 0.1, 0.3)
  step.translate(0, 0.04, 10.7)
  b.add(step, m.stone)
}

// ---------------------------------------------------------------- 正房墙上：玉米串、蒜辫

/**
 * 一挂玉米。
 *
 * 秋天把玉米剥了皮留几片叶子，编成辫子挂在檐下晾——这是北方院子最标志性的一幕。
 * 棒子不能排成整齐的网格：每根错开、转一点角度，才像手工编的。
 * 顶上留几张干叶子（细锥压扁），是整个剪影的关键，少了它就只是一堆黄球。
 */
function cornBundle(b: Batcher, m: MaterialLib, x: number, z: number, rnd: Rand): void {
  // 钉子 + 挂绳
  const nail = new THREE.CylinderGeometry(0.008, 0.008, 0.05, 5)
  nail.rotateX(Math.PI / 2)
  nail.translate(x, 3.16, z - 0.02)
  b.add(nail, m.metal)

  const rope = new THREE.CylinderGeometry(0.007, 0.007, 0.14, 5)
  rope.translate(x, 3.1, z)
  b.add(rope, m.straw)

  // 5 行：3+3+3+3+2 = 14 根玉米，越往下越收，像真的编成一挂
  const rows = [3, 3, 3, 3, 2]
  for (let row = 0; row < rows.length; row++) {
    const cnt = rows[row]
    const y = 3.0 - row * 0.137
    for (let i = 0; i < cnt; i++) {
      const ox = (i - (cnt - 1) / 2) * 0.086 + (rnd() - 0.5) * 0.016
      const cob = new THREE.SphereGeometry(0.046, 8, 5)
      cob.scale(1, 2.2, 0.92)
      cob.rotateZ((rnd() - 0.5) * 0.5)
      cob.rotateX((rnd() - 0.5) * 0.24)
      cob.translate(x + ox, y, z + 0.012 + (rnd() - 0.5) * 0.02)
      // 老嫩不同：浅黄和赭红混着，才不是同一批染色的
      b.add(cob, (row + i) % 2 === 0 ? m.strawLight : m.terracotta)
    }
  }

  // 干叶子：尖朝上吊在挂点上、根部往外散，正好罩住最上面一排棒子
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rnd() * 0.3
    const leaf = new THREE.ConeGeometry(0.032, 0.3, 4)
    leaf.scale(1, 1, 0.45)
    leaf.translate(0, -0.15, 0) // 尖挪到原点
    leaf.rotateZ(Math.cos(a) * 0.24)
    leaf.rotateX(Math.sin(a) * 0.24)
    leaf.translate(x, 3.06, z - 0.005)
    b.add(leaf, m.straw)
  }
}

/**
 * 一辫蒜。
 *
 * 门旁挂蒜跟挂玉米是一个道理：太阳一晒，蒜皮发白，辫子一天比一天轻。
 * 六头蒜由大到小垂下来，越往下越干瘪，一撮干叶收尾。
 */
function garlicBraid(b: Batcher, m: MaterialLib, x: number, z: number, rnd: Rand): void {
  const top = 2.36

  const nail = new THREE.CylinderGeometry(0.008, 0.008, 0.05, 5)
  nail.rotateX(Math.PI / 2)
  nail.translate(x, top + 0.02, z - 0.02)
  b.add(nail, m.metal)

  // 编辫子的干茎
  const stem = new THREE.CylinderGeometry(0.007, 0.005, 0.2, 5)
  stem.translate(x, top - 0.1, z)
  b.add(stem, m.straw)

  for (let i = 0; i < 6; i++) {
    const s = 1 - i * 0.05 // 越往下越干瘪
    const bulb = new THREE.SphereGeometry(0.043 * s, 8, 6)
    bulb.scale(1, 1.15, 0.95)
    bulb.translate(x + (rnd() - 0.5) * 0.022, top - 0.16 - i * 0.062, z + 0.008)
    // 蒜皮是米白的：用 fabric（0xded4c2），比纯白暖，跟砖墙配
    b.add(bulb, m.fabric)
  }

  // 收尾的一撮干叶
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5
    const tail = new THREE.ConeGeometry(0.016, 0.14, 3)
    tail.translate(0, -0.07, 0)
    tail.rotateZ(Math.cos(a) * 0.35)
    tail.rotateX(Math.sin(a) * 0.35)
    tail.translate(x, top - 0.5, z)
    b.add(tail, m.straw)
  }
}

function wallHangings(b: Batcher, m: MaterialLib, rnd: Rand): void {
  // 正房正面在 z = -4，挂件贴墙朝院子里挑出来一点点。
  // 玉米挂在窗户（x 2.65 ~ 4.15）东侧的实墙上，干叶往外散，留出 9 厘米不蹭墙
  cornBundle(b, m, 4.5, -3.91, rnd)
  // 蒜辫挂在门框右边一点，高度够孩子够不着
  garlicBraid(b, m, 1.1, -3.9, rnd)
}

// ---------------------------------------------------------------- 入口

/**
 * 建出全部生活道具。
 *
 * 碰撞体只给「人真的会被绊住」的大件：坛子、水桶、马扎。
 * 扫帚、扁担、铁锹这些细长的东西一律不给碰撞——玩家的胶囊半径 0.28 米，
 * 给它们加碰撞只会让人在墙根莫名其妙卡住。
 */
export function buildProps(): { group: THREE.Group; colliders: PropCollider[] } {
  const group = new THREE.Group()
  group.name = 'props'

  const m = getMaterials()
  const b = new Batcher()
  const colliders: PropCollider[] = []
  const rnd = mulberry32(20040607) // 2004 年夏天，随便挑的一个种子

  // ---- 北墙根 ----
  northWallJars(b, m, colliders)

  // ---- 西侧（柴火垛、西墙根）----
  westTools(b, m)

  // ---- 东侧（水缸边、东墙根）----
  eastSideBuckets(b, m, colliders)

  // ---- 石桌周边 ----
  stoneTableProps(b, m, colliders)

  // ---- 门楼 ----
  gateDressing(group, b, m)

  // ---- 正房墙上 ----
  wallHangings(b, m, rnd)

  // 合并所有静态几何：每个材质一个 mesh，cast + receive 阴影都打开
  b.build(group, true, true)

  return { group, colliders }
}
