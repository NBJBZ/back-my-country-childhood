/**
 * 奶奶和爷爷。
 *
 * 两个人都用最朴素的几何拼出来：躯干是一圈车出来的轮廓，四肢两节，
 * 所以蹲下去膝盖能折、抬手够得着嘴边。这不是为了炫技，是因为这个游戏
 * 里 NPC 的价值全在「在做什么」——奶奶在择菜，爷爷在抽烟，玩家一进院
 * 就能从姿势认出来是谁，不用看脸。
 *
 * 不合并几何（Batcher 那套在这里用不了）：他们要各自转头、蹲下、抽烟。
 * 压开销的办法是别处：所有部件共用 getNpcMaterials() 里那十几份材质，
 * 材质对象只建一次，两个 NPC 之间也共用。
 *
 * 随机数用固定种子的 mulberry32，不碰 Math.random：调光的时候重进几次，
 * 奶奶还站在同一个地方择菜。
 *
 * 对话文本放在这个文件里而不是 dialogue.ts：台词跟人物是一条心的，
 * dialogue.ts 只做「怎么显示」，不管「说什么」。
 */
import * as THREE from 'three'
import type { GameState } from './state'
import type { GameClock } from './time'
import type { InteractionSystem } from './interaction'
import type { QuestLog } from './quests'
import type { WantedSystem } from './wanted'
import type { Inventory } from './inventory'
import { DialogueUI, linesOf, type DialogueScript, type DialogueNode, type DialogueChoice } from './dialogue'
import { seasonOfDay } from './calendar'

const TAU = Math.PI * 2
const NPC_WALK = 0.34
/** 蹲到底的膝角。1.35 弧度差不多是膝盖朝前、小腿立直，老人蹲得住 */

// ---------------------------------------------------------------- 小工具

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

function ridge(from: number, to: number, t: number): number {
  return from + (to - from) * t
}

function shortestAngle(from: number, to: number): number {
  let d = (to - from) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return d
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + shortestAngle(a, b) * t
}

function clampNum(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v
}

function put(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  mesh.rotation.set(rx, ry, rz)
  // NPC 站在院子里，太阳从西边斜下来，不投影就「浮」在地上
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function pivot(parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}

const cyl = (rTop: number, rBottom: number, h: number, seg = 10) =>
  new THREE.CylinderGeometry(rTop, rBottom, h, seg)

const ball = (r: number, seg = 12) => new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2))

// ---------------------------------------------------------------- 材质

interface NpcMaterials {
  skin: THREE.MeshStandardMaterial
  jacketNavy: THREE.MeshStandardMaterial
  trimNavy: THREE.MeshStandardMaterial
  jacketDark: THREE.MeshStandardMaterial
  trimDark: THREE.MeshStandardMaterial
  pants: THREE.MeshStandardMaterial
  shoe: THREE.MeshStandardMaterial
  hairGray: THREE.MeshStandardMaterial
  hairWhite: THREE.MeshStandardMaterial
  glasses: THREE.MeshStandardMaterial
  eye: THREE.MeshStandardMaterial
  mouth: THREE.MeshStandardMaterial
  pipeWood: THREE.MeshStandardMaterial
  pipeBowl: THREE.MeshStandardMaterial
  greens: THREE.MeshStandardMaterial
  pouch: THREE.MeshStandardMaterial
  whittle: THREE.MeshStandardMaterial
  jacketRed: THREE.MeshStandardMaterial
  jacketTeal: THREE.MeshStandardMaterial
  jacketBrown: THREE.MeshStandardMaterial
  jacketBlue: THREE.MeshStandardMaterial
  apron: THREE.MeshStandardMaterial
  scarf: THREE.MeshStandardMaterial
  hairBlack: THREE.MeshStandardMaterial
  straw: THREE.MeshStandardMaterial
}

let cachedMats: NpcMaterials | null = null

function getNpcMaterials(): NpcMaterials {
  if (cachedMats) return cachedMats

  const flat = (color: number, roughness: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })

  cachedMats = {
    // 老人的皮肤比孩子暗一号，也更哑，不要那种塑料反光
    skin: flat(0xc8a184, 0.88),
    jacketNavy: flat(0x3a4655, 0.95),
    trimNavy: flat(0x59667a, 0.95),
    jacketDark: flat(0x2c3239, 0.95),
    trimDark: flat(0x444c55, 0.95),
    pants: flat(0x1f1f22, 0.96),
    shoe: flat(0x171513, 0.9),
    hairGray: flat(0x9b978f, 0.94),
    hairWhite: flat(0xe4e0d5, 0.94),
    glasses: flat(0x8d8b85, 0.42, 0.55),
    eye: flat(0x221d19, 0.55),
    mouth: flat(0x7d5445, 0.9),
    pipeWood: flat(0x4a3626, 0.85),
    pipeBowl: flat(0x2e2a25, 0.7, 0.25),
    greens: flat(0x6d8a44, 0.96),
    pouch: flat(0x413227, 0.96),
    whittle: flat(0xa98d63, 0.9),
    jacketRed: flat(0x8f4a3c, 0.94),
    jacketTeal: flat(0x4f6b68, 0.95),
    jacketBrown: flat(0x6d5a42, 0.95),
    jacketBlue: flat(0x45596b, 0.94),
    apron: flat(0xcfc3a8, 0.96),
    scarf: flat(0xa33b2f, 0.93),
    hairBlack: flat(0x2a2320, 0.92),
    straw: flat(0xbfa768, 0.9),
  }
  return cachedMats
}

// ---------------------------------------------------------------- 骨架

interface RigSpec {
  /** 髋部高度。等于大腿 + 小腿 + 脚掌，这样站直时脚正好落地 */
  hipY: number
  thighLen: number
  shinLen: number
  footH: number
  footLen: number
  hipHalf: number
  thighR: number
  shinR: number
  torsoH: number
  /** 车削轮廓：[半径, 高度]，从腰到肩 */
  torso: readonly (readonly [number, number])[]
  shoulderX: number
  armY: number
  upperArm: number
  foreArm: number
  upperArmR: number
  foreArmR: number
  handR: number
  neckLen: number
  headR: number
}

interface Rig {
  shifter: THREE.Group
  torso: THREE.Group
  head: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  foreL: THREE.Group
  foreR: THREE.Group
  handL: THREE.Group
  handR: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  shinL: THREE.Group
  shinR: THREE.Group
  footL: THREE.Group
  footR: THREE.Group
}

interface Metrics {
  hipY: number
  thighLen: number
  shinLen: number
  ankleH: number
}

function buildRig(root: THREE.Group, spec: RigSpec, mats: NpcMaterials, jacket: THREE.Material): Rig {
  const shifter = new THREE.Group()
  root.add(shifter)

  // ---- 腿：髋 → 膝 → 踝。两节，蹲下时膝盖才折得出来 ----
  const legL = pivot(shifter, -spec.hipHalf, spec.hipY, 0)
  const legR = pivot(shifter, spec.hipHalf, spec.hipY, 0)
  for (const leg of [legL, legR]) {
    put(leg, cyl(spec.thighR, spec.thighR * 0.94, spec.thighLen), mats.pants, 0, -spec.thighLen / 2, 0)
    put(leg, ball(spec.thighR * 0.96, 10), mats.pants, 0, -spec.thighLen, 0)
  }

  const shinL = pivot(legL, 0, -spec.thighLen, 0)
  const shinR = pivot(legR, 0, -spec.thighLen, 0)
  const footL = pivot(shinL, 0, -spec.shinLen, 0)
  const footR = pivot(shinR, 0, -spec.shinLen, 0)
  for (const shin of [shinL, shinR]) {
    put(shin, cyl(spec.shinR, spec.shinR * 0.88, spec.shinLen), mats.pants, 0, -spec.shinLen / 2, 0)
  }
  // 脚掌单拎出来做一个枢轴：蹲的时候小腿是斜的，脚还得平贴在地上
  for (const foot of [footL, footR]) {
    put(
      foot,
      new THREE.BoxGeometry(spec.shinR * 2.2, spec.footH, spec.footLen),
      mats.shoe,
      0,
      -spec.footH / 2,
      spec.footLen * 0.16,
    )
  }

  // ---- 躯干 ----
  const torso = pivot(shifter, 0, spec.hipY, 0)
  const torsoGeo = new THREE.LatheGeometry(
    spec.torso.map(([r, y]) => new THREE.Vector2(r, y)),
    18,
  )
  // 人不是回转体：前后压扁一点，才有胸有背，不是一根柱子
  torsoGeo.scale(1, 1, 0.76)
  torsoGeo.computeVertexNormals()
  put(torso, torsoGeo, jacket)

  // 衣摆：给躯干一个明确的收边，不然下摆会插进裤腰，看不出层次
  const hemR = spec.torso[0][0]
  const hem = new THREE.CylinderGeometry(hemR + 0.004, hemR + 0.012, 0.06, 18)
  hem.scale(1, 1, 0.78)
  put(torso, hem, jacket, 0, 0.022, 0)

  // 脖子
  put(torso, cyl(0.048, 0.054, spec.neckLen), mats.skin, 0, spec.torsoH + spec.neckLen / 2, 0)

  // ---- 头 ----
  const head = pivot(torso, 0, spec.torsoH + spec.neckLen, 0)
  const headY = spec.headR * 0.72
  put(head, ball(spec.headR, 20), mats.skin, 0, headY, 0)

  // ---- 手臂 ----
  const armL = pivot(torso, -spec.shoulderX, spec.armY, 0)
  const armR = pivot(torso, spec.shoulderX, spec.armY, 0)
  const forearms: THREE.Group[] = []
  const hands: THREE.Group[] = []
  for (const arm of [armL, armR]) {
    put(arm, ball(spec.upperArmR * 1.02, 10), jacket, 0, 0, 0)
    put(arm, cyl(spec.upperArmR, spec.upperArmR * 1.06, spec.upperArm), jacket, 0, -spec.upperArm / 2, 0)
    put(arm, ball(spec.upperArmR * 0.98, 10), jacket, 0, -spec.upperArm, 0)

    const fore = pivot(arm, 0, -spec.upperArm, 0)
    put(
      fore,
      cyl(spec.foreArmR, spec.upperArmR * 0.82, spec.foreArm),
      jacket,
      0,
      -spec.foreArm / 2,
      0,
    )
    const hand = pivot(fore, 0, -spec.foreArm, 0)
    const handGeo = ball(spec.handR, 10)
    handGeo.scale(0.82, 1.2, 0.72)
    put(hand, handGeo, mats.skin, 0, -spec.handR * 0.5, 0.004)
    forearms.push(fore)
    hands.push(hand)
  }

  return {
    shifter,
    torso,
    head,
    armL,
    armR,
    foreL: forearms[0],
    foreR: forearms[1],
    handL: hands[0],
    handR: hands[1],
    legL,
    legR,
    shinL,
    shinR,
    footL,
    footR,
  }
}

/** 五官：两个人共用，省得各写一遍比例 */
function addFace(rig: Rig, spec: RigSpec, mats: NpcMaterials, browMat: THREE.Material): void {
  const R = spec.headR
  const cy = R * 0.72

  for (const ex of [-R * 0.36, R * 0.36]) {
    // 眼珠小一点、埋进去一点，老人才是「眼皮松」不是「瞪着眼」
    put(rig.head, ball(0.013, 8), mats.eye, ex, cy + 0.008, R * 0.9)
    // 眉毛
    put(rig.head, new THREE.BoxGeometry(0.034, 0.007, 0.008), browMat, ex, cy + R * 0.28, R * 0.93, 0, 0, ex > 0 ? -0.08 : 0.08)
    // 耳朵
    const ear = ball(0.021, 8)
    ear.scale(0.55, 1, 0.8)
    put(rig.head, ear, mats.skin, ex > 0 ? R * 1.0 : -R * 1.0, cy - 0.008, -R * 0.04)
  }

  const nose = ball(0.017, 8)
  nose.scale(0.9, 1.05, 1.15)
  put(rig.head, nose, mats.skin, 0, cy - R * 0.14, R * 0.97)

  // 嘴：一条很短很淡的横线，别做成笑，笑是动画的事
  put(rig.head, new THREE.BoxGeometry(0.032, 0.005, 0.006), mats.mouth, 0, cy - R * 0.46, R * 0.92)
}

// ---------------------------------------------------------------- 奶奶造型
/** 灶房门口。原始位置 (8.2, 1.2) 落在东厢房碰撞体里（x 6.5~10.8），
 *  所以挪到门板外侧：门在西墙 x≈6.8、z≈0.6，她站在门槛外的空地上 */
const GRANDMA_HOME = { x: 6.15, z: 0.9 }
export const GRANDMA_AREA = { minX: 5.45, maxX: 6.45, minZ: -0.3, maxZ: 2.4 }

const GRANDMA_SPEC: RigSpec = {
  hipY: 0.62,
  thighLen: 0.3,
  shinLen: 0.27,
  footH: 0.05,
  footLen: 0.19,
  hipHalf: 0.075,
  thighR: 0.072,
  shinR: 0.062,
  torsoH: 0.5,
  // 矮胖：腰粗、肚子圆、肩窄，轮廓一出来就是「上岁数的老太太」
  torso: [
    [0.188, 0],
    [0.2, 0.08],
    [0.207, 0.18],
    [0.202, 0.27],
    [0.19, 0.35],
    [0.168, 0.42],
    [0.135, 0.47],
    [0.1, 0.495],
    [0.06, 0.505],
    [0, 0.51],
  ],
  shoulderX: 0.152,
  armY: 0.45,
  upperArm: 0.18,
  foreArm: 0.16,
  upperArmR: 0.05,
  foreArmR: 0.04,
  handR: 0.043,
  neckLen: 0.1,
  headR: 0.117,
}

function dressGrandma(
  rig: Rig,
  spec: RigSpec,
  mats: NpcMaterials,
  root: THREE.Group,
): THREE.Group {
  const R = spec.headR
  const cy = R * 0.72
  const chestZ = 0.156

  // 头发：灰白，往后一拢；再在后面加一个髻
  const cap = new THREE.SphereGeometry(R * 1.05, 18, 14, 0, TAU, 0, Math.PI * 0.48)
  put(rig.head, cap, mats.hairGray, 0, cy + 0.006, -0.004)

  const backHair = ball(R * 0.78, 12)
  backHair.scale(1.12, 1.16, 0.92)
  put(rig.head, backHair, mats.hairGray, 0, cy - 0.012, -R * 0.32)

  put(rig.head, ball(0.056, 12), mats.hairGray, 0, cy + 0.004, -R * 0.98)

  addFace(rig, spec, mats, mats.hairGray)

  // 老花镜：两个细圆环 + 鼻梁，镜腿埋在鬓角里
  const ring = new THREE.TorusGeometry(0.031, 0.0045, 6, 16)
  put(rig.head, ring, mats.glasses, -R * 0.37, cy + 0.008, R * 0.94)
  put(rig.head, ring, mats.glasses, R * 0.37, cy + 0.008, R * 0.94)
  put(rig.head, new THREE.BoxGeometry(0.02, 0.004, 0.004), mats.glasses, 0, cy + 0.008, R * 0.95)
  for (const sx of [-1, 1]) {
    put(
      rig.head,
      new THREE.BoxGeometry(0.003, 0.003, R * 0.62),
      mats.glasses,
      sx * R * 0.6,
      cy + 0.008,
      R * 0.6,
      0,
      sx * 0.1,
      0,
    )
  }

  // 立领
  const collar = new THREE.CylinderGeometry(0.078, 0.092, 0.05, 14)
  collar.scale(1, 1, 0.85)
  put(rig.torso, collar, mats.trimNavy, 0, spec.torsoH - 0.01, 0)

  // 斜襟：一条斜着压过去的边，再钉三个布扣
  put(rig.torso, new THREE.BoxGeometry(0.026, 0.36, 0.016), mats.trimNavy, 0.012, 0.3, chestZ, 0, 0, -0.32)
  const buttonZ = chestZ + 0.009
  for (const [bx, by] of [
    [0.068, 0.415],
    [0.016, 0.325],
    [-0.036, 0.235],
  ] as const) {
    put(rig.torso, ball(0.011, 8), mats.trimNavy, bx, by, buttonZ)
  }

  // 手里的菜：只在择菜的时候露出来，省得她一直拎着一把草到处走
  const greens = new THREE.Group()
  greens.position.set(0, -0.04, 0.02)
  rig.handL.add(greens)
  for (let i = 0; i < 5; i++) {
    const blade = new THREE.BoxGeometry(0.026, 0.012, 0.13)
    put(greens, blade, mats.greens, (i - 2) * 0.012, 0, 0, 0, (i - 2) * 0.14, 0.16)
  }
  put(greens, cyl(0.007, 0.006, 0.05, 6), mats.greens, 0, -0.012, -0.06, 1.3)
  greens.visible = false

  void root
  return greens
}

// ---------------------------------------------------------------- 爷爷造型
/** 正房檐下。碰撞体在 z ≥ -3.7，所以他的活动范围只往院子这边收 */
const GRANDPA_HOME = { x: -3.5, z: -3.4 }
export const GRANDPA_AREA = { minX: -4.85, maxX: -2.15, minZ: -3.45, maxZ: -2.25 }

const GRANDPA_SPEC: RigSpec = {
  hipY: 0.79,
  thighLen: 0.38,
  shinLen: 0.36,
  footH: 0.05,
  footLen: 0.22,
  hipHalf: 0.08,
  thighR: 0.068,
  shinR: 0.058,
  torsoH: 0.58,
  // 瘦高：肩比腰宽，胸口薄，整个人是一条竖线
  torso: [
    [0.136, 0],
    [0.145, 0.1],
    [0.152, 0.22],
    [0.155, 0.33],
    [0.15, 0.42],
    [0.139, 0.5],
    [0.116, 0.55],
    [0.078, 0.573],
    [0, 0.58],
  ],
  shoulderX: 0.142,
  armY: 0.525,
  upperArm: 0.24,
  foreArm: 0.22,
  upperArmR: 0.046,
  foreArmR: 0.038,
  handR: 0.044,
  neckLen: 0.11,
  headR: 0.11,
}

function dressGrandpa(
  rig: Rig,
  spec: RigSpec,
  mats: NpcMaterials,
  root: THREE.Group,
): THREE.Group {
  const R = spec.headR
  const cy = R * 0.72
  const chestZ = 0.122

  // 白头茬：一层很短的壳，只盖到耳上一指，看着像推子推过的
  const cap = new THREE.SphereGeometry(R * 1.025, 18, 12, 0, TAU, 0, Math.PI * 0.4)
  put(rig.head, cap, mats.hairWhite, 0, cy + 0.004, 0)
  const backHair = ball(R * 0.8, 12)
  backHair.scale(1.06, 0.98, 0.88)
  put(rig.head, backHair, mats.hairWhite, 0, cy - 0.014, -R * 0.26)

  addFace(rig, spec, mats, mats.hairWhite)

  // 立领 + 对襟：一条竖着的门襟，五对盘扣
  const collar = new THREE.CylinderGeometry(0.062, 0.074, 0.038, 14)
  collar.scale(1, 1, 0.86)
  put(rig.torso, collar, mats.trimDark, 0, spec.torsoH - 0.008, 0)

  put(rig.torso, new THREE.BoxGeometry(0.024, 0.42, 0.014), mats.trimDark, 0, 0.29, chestZ)
  for (let i = 0; i < 5; i++) {
    const by = 0.09 + i * 0.09
    put(rig.torso, ball(0.01, 8), mats.trimDark, -0.023, by, chestZ + 0.006)
    put(rig.torso, ball(0.01, 8), mats.trimDark, 0.023, by, chestZ + 0.006)
  }

  // 腰间的烟荷包：一个很小的暗色布袋 + 一根绳子，给侧面轮廓添个细节
  const pouch = new THREE.BoxGeometry(0.055, 0.075, 0.028)
  put(rig.torso, pouch, mats.pouch, 0.14, 0.1, 0.06, 0, 0.2, 0.1)
  put(rig.torso, cyl(0.004, 0.004, 0.09, 5), mats.pouch, 0.135, 0.165, 0.06, 0, 0, 0.1)

  // 旱烟袋：挂在右手里，随时能抬到嘴边。
  // 杆子不长，烟锅才不会在抬手时戳到脸——老人抽烟是「含着」，不是举着
  const pipe = pivot(rig.handR, 0, -0.04, 0.06)
  // 杆子朝前上方斜出去（0.9 弧度），手垂下来时烟锅在身前看得见，
  // 抬手时也不会顺着袖子插进胳膊
  put(pipe, cyl(0.0075, 0.009, 0.24, 8), mats.pipeWood, 0, 0.06, 0.0, 0.9, 0, 0)
  const bowlY = 0.06 + Math.cos(0.9) * 0.12
  const bowlZ = Math.sin(0.9) * 0.12
  put(pipe, cyl(0.021, 0.017, 0.036, 10), mats.pipeBowl, 0, bowlY, bowlZ)
  put(pipe, cyl(0.022, 0.022, 0.006, 10), mats.pipeBowl, 0, bowlY + 0.021, bowlZ)
  // 烟嘴：杆的下端，正好贴着手心
  put(pipe, cyl(0.006, 0.004, 0.032, 6), mats.pipeBowl, 0, bowlY - Math.cos(0.9) * 0.24, bowlZ - Math.sin(0.9) * 0.24, 0.9, 0, 0)

  // 脚边的陀螺和刀：等爷爷答应了教，才摆出来（GDD 里那「削了一半的陀螺」）。
  // 挂在 root 上而不是 shifter 上：蹲下时身子会往下沉，地上的东西不能跟着沉
  const whittle = new THREE.Group()
  whittle.position.set(0.4, 0, 0.22)
  const cone = new THREE.ConeGeometry(0.045, 0.09, 10)
  cone.rotateX(Math.PI)
  put(whittle, cone, mats.whittle, 0, 0.05, 0)
  put(whittle, cyl(0.007, 0.007, 0.05, 6), mats.whittle, 0, 0.11, 0)
  put(whittle, new THREE.BoxGeometry(0.024, 0.004, 0.14), mats.glasses, 0.16, 0.004, -0.08, 0, 0.5, 0)
  put(whittle, new THREE.BoxGeometry(0.022, 0.02, 0.05), mats.pouch, 0.2, 0.012, -0.11, 0, 0.5, 0)
  whittle.visible = false
  root.add(whittle)

  return whittle
}

// ---------------------------------------------------------------- 村里的人

/** 中年女人：比奶奶高、比爷爷瘦，肩膀窄，围裙一系就是小卖部的 */
const WOMAN_SPEC: RigSpec = {
  hipY: 0.72,
  thighLen: 0.34,
  shinLen: 0.31,
  footH: 0.05,
  footLen: 0.2,
  hipHalf: 0.075,
  thighR: 0.07,
  shinR: 0.058,
  torsoH: 0.54,
  torso: [
    [0.16, 0],
    [0.168, 0.1],
    [0.178, 0.22],
    [0.185, 0.32],
    [0.176, 0.41],
    [0.156, 0.48],
    [0.12, 0.52],
    [0.075, 0.535],
    [0, 0.54],
  ],
  shoulderX: 0.145,
  armY: 0.49,
  upperArm: 0.23,
  foreArm: 0.21,
  upperArmR: 0.047,
  foreArmR: 0.039,
  handR: 0.04,
  neckLen: 0.09,
  headR: 0.125,
}

/** 老头：比爷爷胖一点，肚子是圆的 */
const MAN_SPEC: RigSpec = {
  hipY: 0.78,
  thighLen: 0.37,
  shinLen: 0.35,
  footH: 0.05,
  footLen: 0.22,
  hipHalf: 0.08,
  thighR: 0.07,
  shinR: 0.06,
  torsoH: 0.575,
  torso: [
    [0.145, 0],
    [0.16, 0.1],
    [0.172, 0.22],
    [0.168, 0.34],
    [0.156, 0.44],
    [0.14, 0.51],
    [0.11, 0.55],
    [0.07, 0.57],
    [0, 0.575],
  ],
  shoulderX: 0.145,
  armY: 0.52,
  upperArm: 0.23,
  foreArm: 0.21,
  upperArmR: 0.046,
  foreArmR: 0.039,
  handR: 0.043,
  neckLen: 0.09,
  headR: 0.115,
}

/** 一年级男孩：腿短、头大，站在大人旁边一眼就能分出来 */
const BOY_SPEC: RigSpec = {
  hipY: 0.5,
  thighLen: 0.26,
  shinLen: 0.24,
  footH: 0.04,
  footLen: 0.16,
  hipHalf: 0.06,
  thighR: 0.055,
  shinR: 0.048,
  torsoH: 0.42,
  torso: [
    [0.115, 0],
    [0.12, 0.08],
    [0.125, 0.17],
    [0.122, 0.26],
    [0.115, 0.33],
    [0.1, 0.38],
    [0.07, 0.41],
    [0, 0.42],
  ],
  shoulderX: 0.105,
  armY: 0.37,
  upperArm: 0.17,
  foreArm: 0.15,
  upperArmR: 0.035,
  foreArmR: 0.03,
  handR: 0.033,
  neckLen: 0.07,
  headR: 0.14,
}

interface DressOptions {
  hair: 'gray' | 'white' | 'black'
  bun?: boolean
  hat?: boolean
  apron?: boolean
  scarf?: boolean
  prop?: 'stick' | 'fan'
}

/** 村里人共用同一套五官，靠头发/帽子/围裙/手里那根东西区分 */
function makeDress(opts: DressOptions) {
  return (rig: Rig, spec: RigSpec, mats: NpcMaterials, _root: THREE.Group): THREE.Group => {
    const R = spec.headR
    const cy = R * 0.72
    const hairMat =
      opts.hair === 'black' ? mats.hairBlack : opts.hair === 'white' ? mats.hairWhite : mats.hairGray

    const cap = new THREE.SphereGeometry(R * 1.04, 18, 14, 0, TAU, 0, Math.PI * 0.5)
    put(rig.head, cap, hairMat, 0, cy + 0.004, -0.004)
    const backHair = ball(R * 0.8, 12)
    backHair.scale(1.08, 1.06, 0.9)
    put(rig.head, backHair, hairMat, 0, cy - 0.012, -R * 0.3)
    if (opts.bun) put(rig.head, ball(R * 0.4, 10), hairMat, 0, cy - 0.02, -R * 0.98)

    addFace(rig, spec, mats, hairMat)

    const collar = new THREE.CylinderGeometry(0.062, 0.078, 0.04, 14)
    collar.scale(1, 1, 0.86)
    put(rig.torso, collar, hairMat === mats.hairBlack ? mats.trimNavy : mats.trimDark, 0, spec.torsoH - 0.008, 0)

    if (opts.apron) {
      const front = spec.torso[2][0] * 0.78
      put(rig.torso, new THREE.BoxGeometry(0.24, 0.34, 0.012), mats.apron, 0, 0.2, front)
      put(rig.torso, new THREE.BoxGeometry(0.2, 0.02, 0.012), mats.trimNavy, 0, 0.37, front + 0.003)
    }

    if (opts.scarf) {
      const t = new THREE.TorusGeometry(0.055, 0.016, 6, 14)
      t.rotateX(Math.PI / 2)
      put(rig.torso, t, mats.scarf, 0, spec.torsoH + 0.01, 0)
      put(rig.torso, new THREE.BoxGeometry(0.05, 0.14, 0.02), mats.scarf, -0.03, spec.torsoH - 0.06, 0.06, 0, 0, 0.2)
    }

    if (opts.hat) {
      const brim = new THREE.CylinderGeometry(R * 1.7, R * 1.7, 0.012, 18)
      put(rig.head, brim, mats.straw, 0, cy + R * 0.7, 0)
      const crown = new THREE.CylinderGeometry(R * 0.78, R * 0.88, 0.08, 16)
      put(rig.head, crown, mats.straw, 0, cy + R * 0.98, 0)
    }

    const prop = new THREE.Group()
    rig.handR.add(prop)
    if (opts.prop === 'stick') {
      put(prop, cyl(0.012, 0.016, 1.15, 6), mats.pipeWood, 0, -0.45, 0, 0.18)
    } else if (opts.prop === 'fan') {
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12, 0, Math.PI), mats.straw)
      fan.position.set(0, -0.42, 0.06)
      fan.rotation.set(-0.5, 0, 0)
      prop.add(fan)
      put(prop, cyl(0.008, 0.008, 0.2, 5), mats.pipeWood, 0, -0.35, 0.03, 0.3)
    } else {
      prop.visible = false
    }
    return prop
  }
}

type VillagerId = 'zhangshen' | 'tiedan' | 'erdaye' | 'zhaoshu'

/** 村里人的蓝图：和奶奶爷爷共用 spawn，只是多了 id 和「算不算大人」 */
type VillagerBlueprint = NpcBlueprint & { kind: 'villager'; villagerId: VillagerId; adult: boolean }

const VILLAGER_BLUEPRINTS: VillagerBlueprint[] = [
  {
    name: 'zhangshen',
    kind: 'villager',
    villagerId: 'zhangshen',
    spec: WOMAN_SPEC,
    home: { x: 14.4, z: 67.6 },
    area: { minX: 13.8, maxX: 15.0, minZ: 66.6, maxZ: 68.4 },
    heading: Math.PI / 2,
    jacket: 'jacketRed',
    squatA: 1.3,
    squatB: 1.9,
    adult: true,
    dress: makeDress({ hair: 'black', bun: true, apron: true }),
  },
  {
    name: 'tiedan',
    kind: 'villager',
    villagerId: 'tiedan',
    spec: BOY_SPEC,
    home: { x: 70, z: -6 },
    area: { minX: 67, maxX: 76, minZ: -8, maxZ: -2.4 },
    heading: 0,
    jacket: 'jacketBlue',
    squatA: 1.2,
    squatB: 1.75,
    adult: false,
    dress: makeDress({ hair: 'black', scarf: true }),
  },
  {
    name: 'erdaye',
    kind: 'villager',
    villagerId: 'erdaye',
    spec: MAN_SPEC,
    home: { x: 7.4, z: 93.6 },
    area: { minX: 2.6, maxX: 9, minZ: 92, maxZ: 98 },
    heading: -Math.PI / 2,
    jacket: 'jacketBrown',
    squatA: 1.3,
    squatB: 1.95,
    adult: true,
    dress: makeDress({ hair: 'white', hat: true, prop: 'fan' }),
  },
  {
    name: 'zhaoshu',
    kind: 'villager',
    villagerId: 'zhaoshu',
    spec: MAN_SPEC,
    home: { x: -44, z: 60 },
    area: { minX: -50, maxX: -38, minZ: 56, maxZ: 66 },
    heading: -Math.PI / 2,
    jacket: 'jacketTeal',
    squatA: 1.3,
    squatB: 1.95,
    adult: true,
    dress: makeDress({ hair: 'gray', hat: true, prop: 'stick' }),
  },
]

// ---------------------------------------------------------------- 行为基类

interface NpcBlueprint {
  name: string
  kind: 'grandma' | 'grandpa' | 'villager'
  villagerId?: VillagerId
  adult?: boolean
  spec: RigSpec
  home: { x: number; z: number }
  area: { minX: number; maxX: number; minZ: number; maxZ: number }
  heading: number
  /** 上身衣料用哪一份。材质本身仍然是共享的那一份，不 clone */
  jacket:
    | 'jacketNavy'
    | 'jacketDark'
    | 'jacketRed'
    | 'jacketTeal'
    | 'jacketBrown'
    | 'jacketBlue'
  squatA: number
  squatB: number
  dress: (rig: Rig, spec: RigSpec, mats: NpcMaterials, root: THREE.Group) => THREE.Group
}

interface Props {
  rig: Rig
  spec: RigSpec
  home: { x: number; z: number }
  area: { minX: number; maxX: number; minZ: number; maxZ: number }
  /** 和造型相关的可动小道具（菜、陀螺） */
  prop: THREE.Group
  /** 蹲到底时的大腿角和小腿角。小腿比大腿更折，膝盖才往前顶、脚还在底下 */
  squatA: number
  squatB: number
}

abstract class Person {
  readonly root: THREE.Group
  protected readonly rig: Rig
  protected readonly spec: RigSpec
  protected readonly home: { x: number; z: number }
  protected readonly area: { minX: number; maxX: number; minZ: number; maxZ: number }
  protected readonly prop: THREE.Group
  protected readonly rnd: () => number
  protected readonly m: Metrics
  protected readonly squatA: number
  protected readonly squatB: number

  protected heading: number
  protected lookYaw = 0
  protected phase = 0
  protected breath = 0
  protected crouch = 0
  protected walking = false
  protected tx: number
  protected tz: number
  protected modeTimer = 3

  // root 由外面传进来：骨架、衣服、地上的陀螺都往同一个组里挂，
  // 场景、交互点、行为三者才能指向同一个变换
  constructor(root: THREE.Group, p: Props, rnd: () => number, heading: number) {
    this.root = root
    this.rig = p.rig
    this.spec = p.spec
    this.home = p.home
    this.area = p.area
    this.prop = p.prop
    this.squatA = p.squatA
    this.squatB = p.squatB
    this.rnd = rnd
    this.m = {
      hipY: p.spec.hipY,
      thighLen: p.spec.thighLen,
      shinLen: p.spec.shinLen,
      ankleH: p.spec.footH,
    }
    this.heading = heading
    this.tx = p.home.x
    this.tz = p.home.z
    this.root.position.set(p.home.x, 0, p.home.z)
    this.root.rotation.y = heading
    this.breath = rnd() * 4
  }

  abstract update(dt: number, playerPos: THREE.Vector3, hold: boolean): void

  /** 让脚边那个小道具露出来。默认什么都不做，只有爷爷用得上 */
  revealWhittling(): void {
    this.prop.visible = true
  }

  /** 存档载入后按记录恢复小道具，默认不管 */
  setWhittling(_visible: boolean): void {
    void _visible
  }

  /** 走到目标点。返回是否到了（到了好让上层换状态） */
  protected travelTo(dt: number, tx: number, tz: number, speed = NPC_WALK): boolean {
    const dx = tx - this.root.position.x
    const dz = tz - this.root.position.z
    const d = Math.hypot(dx, dz)
    if (d < 0.05) return true

    const step = Math.min(d, speed * dt)
    this.root.position.x += (dx / d) * step
    this.root.position.z += (dz / d) * step
    // 朝向用逼近，老人转身慢，一帧掰过去就假了
    this.heading = lerpAngle(this.heading, Math.atan2(dx, dz), Math.min(1, dt * 4.5))
    this.phase += dt * 7.4
    this.walking = true
    return false
  }

  /** 玩家进了 2 米，就转头看他；hold 时干脆整个人转过来 */
  protected lookToward(
    dt: number,
    playerPos: THREE.Vector3,
    radius: number,
    canTurnBody: boolean,
  ): void {
    const dx = playerPos.x - this.root.position.x
    const dz = playerPos.z - this.root.position.z
    const d = Math.hypot(dx, dz)

    let want: number
    if (d > 0.001 && d < radius) {
      const ang = Math.atan2(dx, dz)
      if (canTurnBody) this.heading = lerpAngle(this.heading, ang, Math.min(1, dt * 2.4))
      want = clampNum(shortestAngle(this.heading, ang), -0.9, 0.9)
    } else {
      // 没人靠近的时候，脑袋缓慢扫一下院子，别像站岗
      want = Math.sin(this.breath * 0.32) * 0.12
    }
    this.lookYaw += (want - this.lookYaw) * Math.min(1, dt * 5)
  }

  /** 蹲：大腿往前折、小腿相对回正，脚掌就还贴着地 */
  protected applyPose(): void {
    // 蹲：大腿往前折 a，小腿再相对折 b。b > a 时小腿是斜的，
    // 膝盖顶在前头、脚还踩在屁股底下，才像蹲着而不是坐凳子
    const a = this.squatA * this.crouch
    const b = this.squatB * this.crouch
    const swing = this.walking ? Math.sin(this.phase) * 0.4 : 0

    this.rig.legL.rotation.x = -a + swing
    this.rig.legR.rotation.x = -a - swing
    this.rig.shinL.rotation.x = b + Math.max(0, -swing) * 0.45
    this.rig.shinR.rotation.x = b + Math.max(0, swing) * 0.45
    // 脚掌把这两节的角度抵回来，鞋底始终贴着地
    this.rig.footL.rotation.x = a - b - swing * 0.2
    this.rig.footR.rotation.x = a - b + swing * 0.2

    const drop =
      this.m.hipY - (this.m.ankleH + this.m.shinLen * Math.cos(b - a) + this.m.thighLen * Math.cos(a))
    const bob = this.walking ? Math.abs(Math.sin(this.phase)) * 0.012 : 0
    const breathe = Math.sin(this.breath * 1.5) * 0.0035
    this.rig.shifter.position.y = -drop + bob + breathe

    // 走路时身上左右摆一点。老年人走路就是这个摆
    this.rig.shifter.rotation.z = this.walking ? Math.sin(this.phase) * 0.03 : 0

    this.rig.torso.rotation.x = 0.36 * this.crouch + (this.walking ? -0.05 : 0)
    this.rig.head.rotation.x = 0.16 * this.crouch + Math.sin(this.breath * 1.1) * 0.015
    this.rig.head.rotation.y = this.lookYaw

    this.root.rotation.y = this.heading
  }

  protected pickWanderPoint(): void {
    this.tx = ridge(this.area.minX, this.area.maxX, this.rnd())
    this.tz = ridge(this.area.minZ, this.area.maxZ, this.rnd())
  }
}

// ---------------------------------------------------------------- 奶奶

class GrandmaNpc extends Person {
  private mode: 'idle' | 'walk' | 'pick' = 'pick'
  private raiseTimer = 6
  private raiseT = -1

  update(dt: number, playerPos: THREE.Vector3, hold: boolean): void {
    this.breath += dt
    this.walking = false
    this.modeTimer -= dt

    if (hold && this.mode === 'walk') {
      // 说着话还往别处走，太不近人情
      this.mode = 'idle'
      this.modeTimer = 2
    } else if (!hold && this.modeTimer <= 0) {
      this.chooseMode()
    }

    if (this.mode === 'walk' && !hold) {
      if (this.travelTo(dt, this.tx, this.tz)) {
        this.mode = 'idle'
        this.modeTimer = 0.3
      }
    }

    const wantCrouch = this.mode === 'pick' ? 1 : 0
    this.crouch += (wantCrouch - this.crouch) * Math.min(1, dt * 2.6)

    this.lookToward(dt, playerPos, hold ? 3.2 : 2.4, this.mode !== 'walk' || hold)

    // ---- 手 ----
    let armL = 0
    let armR = 0
    let fore = -0.06

    if (this.walking) {
      const s = Math.sin(this.phase) * 0.36
      armL = s
      armR = -s
    }

    if (this.crouch > 0.04) {
      // 蹲着择菜：两只手在身前，一轻一重地翻
      const c = this.crouch
      const work = Math.sin(this.breath * 2.7)
      armL = -0.95 * c + work * 0.1 * c
      armR = -0.95 * c - work * 0.1 * c
      fore = -0.5 * c
    } else {
      // 站着的时候偶尔抬手扶一下镜子
      this.raiseTimer -= dt
      if (this.raiseT < 0 && this.raiseTimer <= 0) {
        this.raiseT = 0
        this.raiseTimer = 9 + this.rnd() * 8
      }
      if (this.raiseT >= 0) {
        this.raiseT += dt
        const p = this.raiseT / 1.2
        if (p >= 1) {
          this.raiseT = -1
        } else {
          const k = Math.sin(p * Math.PI)
          armR = -1.3 * k
          fore = -0.85 * k
        }
      }
    }

    this.rig.armL.rotation.x = armL
    this.rig.armR.rotation.x = armR
    this.rig.foreL.rotation.x = fore
    this.rig.foreR.rotation.x = fore
    this.prop.visible = this.crouch > 0.4

    this.applyPose()
  }

  private chooseMode(): void {
    const r = this.rnd()
    if (r < 0.42) {
      this.mode = 'pick'
      this.modeTimer = 5 + this.rnd() * 5
    } else if (r < 0.72) {
      this.mode = 'idle'
      this.modeTimer = 3 + this.rnd() * 3.5
    } else {
      this.mode = 'walk'
      this.modeTimer = 8
      this.pickWanderPoint()
    }
  }
}

// ---------------------------------------------------------------- 爷爷

class GrandpaNpc extends Person {
  private mode: 'squat' | 'stand' | 'walk' = 'squat'
  private puffTimer = 4
  private puffT = -1
  private standTimer = 3
  private stretchT = -1
  private headPitch = 0
  /** 伸懒腰时上身往后仰一点，applyPose 之后再补上，不然会被覆盖 */
  private torsoLean = 0

  update(dt: number, playerPos: THREE.Vector3, hold: boolean): void {
    this.breath += dt
    this.walking = false
    this.modeTimer -= dt

    if (hold && this.mode === 'walk') {
      this.mode = 'squat'
      this.modeTimer = 3
    } else if (!hold && this.modeTimer <= 0) {
      this.chooseMode()
    }

    if (this.mode === 'walk' && !hold) {
      if (this.travelTo(dt, this.tx, this.tz)) {
        this.mode = 'squat'
        this.modeTimer = 6 + this.rnd() * 6
      }
    }

    const wantCrouch = this.mode === 'squat' ? 1 : 0
    this.crouch += (wantCrouch - this.crouch) * Math.min(1, dt * 2.2)

    this.lookToward(dt, playerPos, hold ? 3.4 : 2.2, this.mode !== 'walk' || hold)

    // ---- 手 ----
    let armL = 0
    let armR = 0
    let foreL = -0.05
    let foreR = -0.05
    this.headPitch = 0
    this.torsoLean = 0

    if (this.walking) {
      const s = Math.sin(this.phase) * 0.3
      armL = s
      armR = -s
    }

    if (this.crouch > 0.04) {
      const c = this.crouch
      // 左手搭在膝盖上撑着，右手一直捏着烟袋
      armL = -0.55 * c
      foreL = -0.8 * c
      armR = -0.3 * c
      foreR = -0.45 * c
    }

    // 抽烟：每隔一阵把烟袋抬到嘴边，叼住，再放下
    this.puffTimer -= dt
    if (this.puffT < 0 && this.puffTimer <= 0) {
      this.puffT = 0
      this.puffTimer = 5 + this.rnd() * 4
    }
    if (this.puffT >= 0) {
      this.puffT += dt
      const p = this.puffT / 2.6
      if (p >= 1) {
        this.puffT = -1
      } else {
        // 抬手快、叼住久、放下慢：sin 的窗口太对称，所以分段
        const k = p < 0.22 ? p / 0.22 : p < 0.7 ? 1 : (1 - p) / 0.3
        armR -= 1.05 * k
        foreR -= 0.95 * k
        this.headPitch += 0.1 * k
      }
    }

    // 站着的时候伸个懒腰
    if (this.mode === 'stand') {
      this.standTimer -= dt
      if (this.stretchT < 0 && this.standTimer <= 0) {
        this.stretchT = 0
      }
      if (this.stretchT >= 0) {
        this.stretchT += dt
        const p = this.stretchT / 2.2
        if (p >= 1) {
          this.stretchT = -1
          this.standTimer = 2 + this.rnd() * 2
        } else {
          const k = Math.sin(p * Math.PI)
          armL = -2.45 * k
          armR = -2.45 * k
          foreL = -0.15 * k
          foreR = -0.15 * k
          this.torsoLean = -0.12 * k
        }
      }
    }

    this.rig.armL.rotation.x = armL
    this.rig.armR.rotation.x = armR
    this.rig.foreL.rotation.x = foreL
    this.rig.foreR.rotation.x = foreR

    this.applyPose()
    // 抽烟时下巴跟着点一下，伸懒腰时上身往后仰
    this.rig.head.rotation.x += this.headPitch
    this.rig.torso.rotation.x += this.torsoLean
  }

  /** 答应教削陀螺之后，脚边才出现那个削了一半的陀螺 */
  revealWhittling(): void {
    this.prop.visible = true
  }

  setWhittling(visible: boolean): void {
    this.prop.visible = visible
  }

  private chooseMode(): void {
    const r = this.rnd()
    if (r < 0.72) {
      this.mode = 'squat'
      this.modeTimer = 6 + this.rnd() * 7
    } else if (r < 0.88) {
      this.mode = 'stand'
      this.modeTimer = 4 + this.rnd() * 3
      this.standTimer = 1.5 + this.rnd() * 2
    } else {
      this.mode = 'walk'
      this.modeTimer = 8
      this.pickWanderPoint()
    }
  }
}

// ---------------------------------------------------------------- 村里的人

/** 会溜达、会聊天、被通缉时会追你的普通村民 */
class VillagerNpc extends Person {
  readonly villagerId: VillagerId
  readonly adult: boolean
  /** 由通缉系统每帧拨过来 */
  chase = false

  private mode: 'idle' | 'walk' = 'idle'

  constructor(
    root: THREE.Group,
    p: Props,
    rnd: () => number,
    heading: number,
    id: VillagerId,
    adult: boolean,
  ) {
    super(root, p, rnd, heading)
    this.villagerId = id
    this.adult = adult
    this.modeTimer = 1.5 + rnd() * 3
  }

  update(dt: number, playerPos: THREE.Vector3, hold: boolean): void {
    this.breath += dt
    this.walking = false

    let armL = 0
    let armR = 0
    let foreL = -0.06
    let foreR = -0.06

    if (this.chase && !hold) {
      const dx = playerPos.x - this.root.position.x
      const dz = playerPos.z - this.root.position.z
      const d = Math.hypot(dx, dz)
      if (d > 1.1) {
        this.travelTo(dt, playerPos.x, playerPos.z, 1.45)
      } else {
        this.heading = lerpAngle(this.heading, Math.atan2(dx, dz), Math.min(1, dt * 7))
      }
      // 举着手追，跑起来一颠一颠
      const s = Math.sin(this.breath * 9) * 0.14
      armL = -0.85 + s
      armR = -0.85 - s
      foreL = -0.25
      foreR = -0.25
    } else {
      this.modeTimer -= dt
      if (!hold && this.modeTimer <= 0) this.chooseMode()

      if (this.mode === 'walk' && !hold) {
        if (this.travelTo(dt, this.tx, this.tz)) {
          this.mode = 'idle'
          this.modeTimer = 2.5 + this.rnd() * 5
        }
      }

      this.lookToward(dt, playerPos, hold ? 3.4 : 2.8, this.mode !== 'walk' || hold)

      if (this.walking) {
        const s = Math.sin(this.phase) * 0.32
        armL = s
        armR = -s
      }
    }

    this.rig.armL.rotation.x = armL
    this.rig.armR.rotation.x = armR
    this.rig.foreL.rotation.x = foreL
    this.rig.foreR.rotation.x = foreR

    this.applyPose()
  }

  private chooseMode(): void {
    if (this.rnd() < 0.5) {
      this.mode = 'idle'
      this.modeTimer = 4 + this.rnd() * 7
    } else {
      this.mode = 'walk'
      this.modeTimer = 9
      this.pickWanderPoint()
    }
  }
}

// ---------------------------------------------------------------- 台词

const G = '奶奶'
const Y = '爷爷'
const nn = linesOf

interface GrandmaScriptOptions {
  state: GameState
  clock: GameClock
}

/**
 * 奶奶的台词：按「现在几点」开场，按「身上什么状况」往下接，
 * 最后总会落到一句「菜还没择完」上——她想让你搭把手，但从不直说。
 */
export function buildGrandmaScript({ state, clock }: GrandmaScriptOptions): DialogueScript {
  const h = clock.hourFloat
  const hungry = state.hunger > 70
  const thirsty = state.thirst > 70
  const sad = state.mood < 45

  // 饿了优先：肚子叫这件事比渴更急，也比「不高兴」更好开口
  const statusId = hungry ? 'g_hungry' : sad ? 'g_sad' : thirsty ? 'g_thirsty' : 'g_offer'

  let start = 'g_day'
  if (h >= 22 || h < 5) start = 'g_night'
  else if (h >= 6 && h < 9) start = 'g_morning'
  else if (h >= 11 && h < 14) start = 'g_noon'
  else if (h >= 17 && h < 19) start = 'g_dusk'

  const nodes: Record<string, DialogueNode> = {
    g_morning: {
      lines: nn(G, '起来啦？锅里有粥，自己盛去。', '脸洗了没？耳朵后头。'),
      next: statusId,
    },
    g_noon: {
      lines: nn(G, '饿了吧？给你留了半个馒头。'),
      next: statusId,
    },
    g_dusk: {
      lines: nn(G, '别在外头野了，天要黑了。', '鸡都上架了。'),
      next: statusId,
    },
    g_day: {
      lines: nn(G, '慢点跑，院里都是土。'),
      next: statusId,
    },
    g_night: {
      lines: nn(G, '还不睡？明天起不来。', '灯绳拉了，别费电。'),
      next: 'g_night_end',
    },
    g_night_end: {
      lines: nn(G, '听见没？明早还得上学。'),
    },

    g_hungry: {
      lines: nn(G, '肚子叫了吧？我就知道。', '锅里温着一个，拿去。'),
      choices: [
        {
          text: '我拿着吃了',
          effect: () => {
            state.eat(25)
            state.note('吃了奶奶给的馒头')
          },
          next: 'g_fed',
        },
        { text: '还不饿，等晚饭', next: 'g_leave_food' },
      ],
    },
    g_fed: {
      lines: nn(G, '吃完把碗搁锅里，别搁窗台上。', '窗台上有灰。'),
      next: 'g_offer',
    },
    g_leave_food: {
      lines: nn(G, '拿着。饿着肚子跑，风一吹就倒。'),
      next: 'g_offer',
    },

    g_thirsty: {
      lines: nn(G, '缸里有水，别喝生水。'),
      choices: [
        {
          text: '我去舀一瓢',
          effect: () => {
            state.drink(35)
            state.note('舀了一瓢水')
          },
          next: 'g_drink_ok',
        },
        { text: '不渴', next: 'g_drink_no' },
      ],
    },
    g_drink_ok: {
      lines: nn(G, '舀完把瓢扣回去，别老漂着。'),
      next: 'g_offer',
    },
    g_drink_no: {
      lines: nn(G, '渴了再喝，别硬扛。'),
      next: 'g_offer',
    },

    g_sad: {
      lines: nn(G, '咋了？谁欺负你了？', '跟奶奶说说。'),
      choices: [
        {
          text: '没事，就是不想说话',
          effect: () => state.addMood(3),
          next: 'g_sad_quiet',
        },
        {
          text: '（在门槛上坐下）',
          effect: () => {
            state.addMood(7)
            state.note('在门槛上坐了一会儿')
          },
          next: 'g_sad_sit',
        },
      ],
    },
    g_sad_quiet: {
      lines: nn(G, '不说就不说。锅里有热水，自己倒。'),
    },
    g_sad_sit: {
      lines: nn(G, '坐会儿吧。门帘我给你掀着。'),
    },

    g_offer: {
      lines: nn(G, '菜还没择完呢。'),
      choices: [
        {
          text: '我帮您择',
          effect: () => {
            state.spendStamina(4)
            state.addMood(6)
            state.note('帮奶奶择菜')
          },
          next: 'g_pick_help',
        },
        { text: '我出去玩会儿', next: 'g_pick_no' },
      ],
    },
    g_pick_help: {
      lines: nn(G, '黄叶子掐了，根别掐太狠。', '手轻点儿，菜帮子一掰就碎。'),
      next: 'g_pick_done',
    },
    g_pick_done: {
      lines: nn(G, '择完搁盆里。洗洗手再跑，指甲缝里都是泥。'),
    },
    g_pick_no: {
      lines: nn(G, '去吧。饭好了喊你，甭跑远。'),
    },
  }

  return { start, nodes }
}

interface GrandpaScriptOptions {
  state: GameState
  clock: GameClock
  /** 这是第几次找他说话。够了三次，他才肯「教你削个陀螺」 */
  visits: number
  /** 今天捡没捡过东西（打枣、捡石头都算），让他问一句「哪来的」 */
  hasPickup: boolean
}

/**
 * 爷爷的台词一句话顶一句，不给解释。
 * 情感锚点（你爸小时候也这样）挂在他教你削陀螺之后——不是他主动讲，
 * 是你蹲下来陪他做同一件事，他自己想起来的。这样才不煽。
 */
export function buildGrandpaScript({
  state,
  clock,
  visits,
  hasPickup,
}: GrandpaScriptOptions): DialogueScript {
  const h = clock.hourFloat

  let start = 'y_afternoon'
  if (h >= 22 || h < 5) start = 'y_night'
  else if (hasPickup) start = 'y_pickup'
  else if (h >= 6 && h < 9) start = 'y_morning'
  else if (visits >= 3 && h >= 12 && h < 17) start = 'y_top'
  else if (h >= 17 && h < 19) start = 'y_dusk'

  const nodes: Record<string, DialogueNode> = {
    y_morning: {
      lines: nn(Y, '嗯。', '柴劈好了。'),
      choices: [
        {
          text: '我帮您码上',
          effect: () => {
            state.spendStamina(5)
            state.addMood(3)
            state.note('帮爷爷码柴')
          },
          next: 'y_stack',
        },
        { text: '哦', next: 'y_morning_end' },
      ],
    },
    y_stack: {
      lines: nn(Y, '码齐，别倒。', '看着点脚。'),
    },
    y_morning_end: {
      lines: nn(Y, '去吃饭。'),
    },

    y_afternoon: {
      lines: nn(Y, '嗯。', '日头毒，别在院里站着。'),
    },
    y_dusk: {
      lines: nn(Y, '天要冷了。', '门插上。'),
    },
    y_night: {
      lines: nn(Y, '插门。', '睡。'),
    },

    y_pickup: {
      lines: nn(Y, '那玩意儿哪来的？'),
      choices: [
        { text: '枣树底下捡的', next: 'y_pickup_true' },
        { text: '二婶给的', next: 'y_pickup_lie' },
      ],
    },
    y_pickup_true: {
      lines: nn(Y, '嗯。', '树根底下别去，有蛇。'),
    },
    y_pickup_lie: {
      lines: nn(Y, '嗯。', '她给你，你谢了没有。'),
    },

    y_top: {
      lines: nn(Y, '过来。', '教你削个陀螺。'),
      choices: [
        {
          text: '我学',
          effect: () => state.addMood(6),
          next: 'y_top_learn',
        },
        { text: '我先出去玩', next: 'y_top_later' },
      ],
    },
    y_top_learn: {
      lines: nn(Y, '先削圆，再削尖。', '刀口往外推，别冲着自己。'),
      next: 'y_father',
    },
    y_father: {
      lines: nn(Y, '你爸小时候也这样。', '坐我这儿，削一下午。削坏了一堆，也不吭声。'),
      next: 'y_father_end',
    },
    y_father_end: {
      lines: nn(Y, '拿着。转不起来再找我。'),
    },
    y_top_later: {
      lines: nn(Y, '搁这儿吧。', '想学再来。'),
    },
  }

  return { start, nodes }
}

// ---------------------------------------------------------------- 村里人的台词

interface VillagerScriptCtx {
  state: GameState
  clock: GameClock
  quests: QuestLog
  wanted: WantedSystem
  inv: Inventory
  say: (text: string, ms?: number) => void
}

function buildVillagerScript(id: VillagerId, ctx: VillagerScriptCtx): DialogueScript {
  const nn = linesOf

  if (id === 'zhangshen') {
    const tip = ctx.quests.stage('candy') === 0 ? ctx.quests.talk('zhangshen') : null
    const stage = ctx.quests.stage('candy')
    const intro =
      tip ??
      (stage === 1
        ? '冰棍在柜上。钱放铁盒里，自己找。'
        : stage >= 3
          ? '下回别跑那么快，摔了算谁的。'
          : '来啦。今天要点啥？')

    const nodes: Record<string, DialogueNode> = {
      a: { lines: nn('张婶', intro) },
    }

    if (stage === 1) {
      nodes.a.next = 'take'
      nodes.take = {
        lines: nn('张婶', '挑一根吧。'),
        choices: [
          {
            text: '买一根（2 毛）',
            effect: () => {
              if (ctx.state.money < 0.2) {
                ctx.say('兜里不够两毛。', 2200)
                return
              }
              ctx.state.addMoney(-0.2)
              ctx.inv.add('ice')
              ctx.state.addMood(6)
              ctx.state.drink(8)
              ctx.state.note('买了冰棍')
              ctx.say('奶油味的，化得比吃得快。', 2600)
            },
          },
          {
            text: '拿了就跑',
            effect: () => {
              ctx.inv.add('ice')
              ctx.state.addMood(5)
              ctx.state.drink(8)
              ctx.quests.notify('stolen')
              ctx.wanted.report(50)
              ctx.say('你抓起冰棍就往外跑。张婶在后面喊了一声你的小名。', 3400)
            },
          },
          { text: '算了，看看就走' },
        ],
      }
    }
    return { start: 'a', nodes }
  }

  if (id === 'tiedan') {
    const tip = ctx.quests.stage('kite') === 0 ? ctx.quests.talk('tiedan') : null
    const stage = ctx.quests.stage('kite')
    const intro =
      tip ??
      (stage === 1
        ? '风筝还在枣树上挂着呢。你倒是去啊。'
        : stage === 2
          ? '我的风筝！你真够下来了？'
          : '弹珠带了吗？')
    const nodes: Record<string, DialogueNode> = {
      a: { lines: nn('铁蛋', intro) },
    }
    if (stage === 2) {
      nodes.a.choices = [
        {
          text: '把风筝给他',
          effect: () => {
            const msg = ctx.quests.talk('tiedan')
            if (msg) ctx.say(msg, 3000)
          },
        },
        { text: '再玩两天' },
      ]
    }
    return { start: 'a', nodes }
  }

  if (id === 'erdaye') {
    const level = ctx.wanted.level
    const h = ctx.clock.hourFloat
    const intro =
      level >= 2
        ? '……你跑啥？站住！'
        : level >= 1
          ? '我看见了。你爷爷知道不？'
          : h < 9
            ? '起这么早，去拾粪啊？'
            : h < 13
              ? '晌午了，回家吃饭去。'
              : h < 18
                ? '后晌风大，别在野地里疯跑。'
                : '天擦黑了，还不回去？'
    return {
      start: 'a',
      nodes: {
        a: { lines: nn('二大爷', intro), next: 'b' },
        b: {
          lines: nn('二大爷', '村东头那水坑，夏天别一个人下去。底下是淤泥。'),
          choices: [
            { text: '水坑里有鱼吗', next: 'c' },
            { text: '知道了' },
          ],
        },
        c: {
          lines: nn('二大爷', '有，小鲫鱼。你爷爷小时候在那摸过一盆。', '现在没人摸了。'),
        },
      },
    }
  }

  // 老赵：放羊的，常在水坑北边
  const season = seasonOfDay(ctx.clock.day)
  const intro =
    season === 'summer'
      ? '羊在坡上吃草，你离水边远点。'
      : season === 'winter'
        ? '冰上滑是滑，别往中间去。'
        : season === 'spring'
          ? '开春了，羊掉毛，一薅一把。'
          : '秋后草籽饱，羊肥了。'
  return {
    start: 'a',
    nodes: {
      a: {
        lines: nn('老赵', intro),
        choices: [
          { text: '羊咬人吗', next: 'b' },
          { text: '我走了' },
        ],
      },
      b: { lines: nn('老赵', '不咬。顶人。你站它前头试试。', '逗你呢，别试。') },
    },
  }
}

// ---------------------------------------------------------------- 组装

export interface NpcPoint {
  id: string
  label: string
  x: number
  z: number
  adult: boolean
}

export interface NpcHooks {
  quests: QuestLog
  wanted: WantedSystem
  inventory: Inventory
  say: (text: string, ms?: number) => void
}

export interface NpcHandle {
  update: (dt: number, playerPos: THREE.Vector3, chase: boolean) => void
  /** 读档或新游戏后，按存档里的记录恢复爷爷脚边的陀螺 */
  sync: () => void
  /**
   * 对话 UI。主循环拿它判断 isOpen 来屏蔽移动/跳跃，
   * 每帧的推进已经并进 update() 里了，这里只是给外面一个查询口。
   */
  dialogue: DialogueUI
  /** 小地图上的点 */
  points: () => NpcPoint[]
  /** 追捕时判断「被谁拎住」 */
  nearestAdultDistance: (pos: THREE.Vector3) => number
  /** 只算正在追你的人，避免躲在家里被奶奶误抓 */
  nearestChaserDistance: (pos: THREE.Vector3) => number
}

/** 一句任务对话，不掺别的 */
function questScript(speaker: string, text: string): DialogueScript {
  return { start: 'q', nodes: { q: { lines: linesOf(speaker, text) } } }
}

const VILLAGER_LABEL: Record<VillagerId, string> = {
  zhangshen: '和张婶说说话',
  tiedan: '和铁蛋说说话',
  erdaye: '听二大爷说两句',
  zhaoshu: '和放羊的老赵说说话',
}

function spawn(blueprint: NpcBlueprint, mats: NpcMaterials, seed: number): Person {
  const root = new THREE.Group()
  root.name = blueprint.name

  // 先把骨头和衣服挂进 root，再交给行为类：位置、朝向只有一个来源
  const rig = buildRig(root, blueprint.spec, mats, mats[blueprint.jacket])
  const prop = blueprint.dress(rig, blueprint.spec, mats, root)

  const rnd = mulberry32(seed)
  const props: Props = {
    rig,
    spec: blueprint.spec,
    home: blueprint.home,
    area: blueprint.area,
    prop,
    squatA: blueprint.squatA,
    squatB: blueprint.squatB,
  }

  return blueprint.kind === 'grandma'
    ? new GrandmaNpc(root, props, rnd, blueprint.heading)
    : blueprint.kind === 'grandpa'
      ? new GrandpaNpc(root, props, rnd, blueprint.heading)
      : new VillagerNpc(root, props, rnd, blueprint.heading, blueprint.villagerId!, blueprint.adult ?? true)
}

const GRANDMA_BLUEPRINT: NpcBlueprint = {
  name: 'grandma',
  kind: 'grandma',
  spec: GRANDMA_SPEC,
  home: GRANDMA_HOME,
  area: GRANDMA_AREA,
  // 面朝西，正对着院子，谁进门她都看得见
  heading: -Math.PI / 2,
  jacket: 'jacketNavy',
  squatA: 1.25,
  squatB: 1.86,
  dress: dressGrandma,
}

const GRANDPA_BLUEPRINT: NpcBlueprint = {
  name: 'grandpa',
  kind: 'grandpa',
  spec: GRANDPA_SPEC,
  home: GRANDPA_HOME,
  area: GRANDPA_AREA,
  heading: 0,
  jacket: 'jacketDark',
  squatA: 1.3,
  squatB: 1.95,
  dress: dressGrandpa,
}

/** 今天做过的事里有没有「捡到过东西」，爷爷据此问一句「哪来的」 */
function pickedSomething(state: GameState): boolean {
  return state.deeds.some(
    (d) => d.includes('捡') || d.includes('打了枣') || d.includes('兜') || d.includes('枣'),
  )
}

export function createNpcs(
  scene: THREE.Scene,
  interaction: InteractionSystem,
  state: GameState,
  clock: GameClock,
  hooks: NpcHooks,
): NpcHandle {
  const mats = getNpcMaterials()

  const grandma = spawn(GRANDMA_BLUEPRINT, mats, 0x51a7)
  const grandpa = spawn(GRANDPA_BLUEPRINT, mats, 0x2b19)
  scene.add(grandma.root, grandpa.root)

  const villagers = VILLAGER_BLUEPRINTS.map((bp, i) => {
    const v = spawn(bp, mats, 0x1a2b + i * 0x7919) as VillagerNpc
    scene.add(v.root)
    return v
  })

  const dialogue = new DialogueUI()
  const villagerCtx: VillagerScriptCtx = {
    state,
    clock,
    quests: hooks.quests,
    wanted: hooks.wanted,
    inv: hooks.inventory,
    say: hooks.say,
  }

  // 一天只问一次「哪来的」，问多了就成审问了
  let pickupAskedDay = -1

  interaction.add({
    id: 'npc-grandma',
    // 传的是同一个 Vector3 引用：奶奶走动，交互点跟着走
    position: grandma.root.position,
    radius: 2.0,
    label: () => (dialogue.isOpen ? null : '和奶奶说说话'),
    onInteract: () => {
      if (dialogue.isOpen) return
      const questLine = hooks.quests.talk('grandma')
      dialogue.play(
        questLine ? questScript('奶奶', questLine) : buildGrandmaScript({ state, clock }),
      )
    },
  })

  interaction.add({
    id: 'npc-grandpa',
    position: grandpa.root.position,
    radius: 2.0,
    label: () => (dialogue.isOpen ? null : '和爷爷说说话'),
    onInteract: () => {
      if (dialogue.isOpen) return
      const questLine = hooks.quests.talk('grandpa')
      if (questLine) {
        dialogue.play(questScript('爷爷', questLine))
        return
      }

      const visits = state.getFlag('grandpaVisits') + 1
      state.setFlag('grandpaVisits', visits)
      if (visits >= 3) grandpa.revealWhittling()

      const askPickup = pickedSomething(state) && pickupAskedDay !== clock.day
      if (askPickup) pickupAskedDay = clock.day

      dialogue.play(
        buildGrandpaScript({
          state,
          clock,
          visits,
          hasPickup: askPickup,
        }),
      )
    },
  })

  for (const v of villagers) {
    interaction.add({
      id: `npc-${v.villagerId}`,
      position: v.root.position,
      radius: 2.0,
      label: () => (dialogue.isOpen ? null : VILLAGER_LABEL[v.villagerId]),
      onInteract: () => {
        if (dialogue.isOpen) return
        dialogue.play(buildVillagerScript(v.villagerId, villagerCtx))
      },
    })
  }

  const adults: Person[] = [grandma, grandpa, ...villagers.filter((v) => v.adult)]

  return {
    dialogue,
    sync: () => {
      grandpa.setWhittling(state.getFlag('grandpaVisits') >= 3)
    },
    update: (dt: number, playerPos: THREE.Vector3, chase: boolean) => {
      // 说话的时候人停住、转过身来，别一边聊一边溜达
      const hold = dialogue.isOpen
      grandma.update(dt, playerPos, hold)
      grandpa.update(dt, playerPos, hold)

      for (const v of villagers) {
        // 追出二十多米就放弃，不然全村人跟着你跑到天边
        v.chase = chase && v.adult && v.root.position.distanceTo(playerPos) < 26
        v.update(dt, playerPos, hold)
      }

      dialogue.update()
    },
    points: () => [
      { id: 'grandma', label: '奶奶', x: grandma.root.position.x, z: grandma.root.position.z, adult: true },
      { id: 'grandpa', label: '爷爷', x: grandpa.root.position.x, z: grandpa.root.position.z, adult: true },
      ...villagers.map((v) => ({
        id: v.villagerId,
        label: VILLAGER_LABEL[v.villagerId],
        x: v.root.position.x,
        z: v.root.position.z,
        adult: v.adult,
      })),
    ],
    nearestAdultDistance: (pos: THREE.Vector3) => {
      let best = Infinity
      for (const a of adults) {
        const d = Math.hypot(a.root.position.x - pos.x, a.root.position.z - pos.z)
        if (d < best) best = d
      }
      return best
    },
    nearestChaserDistance: (pos: THREE.Vector3) => {
      let best = Infinity
      for (const v of villagers) {
        if (!v.chase) continue
        const d = Math.hypot(v.root.position.x - pos.x, v.root.position.z - pos.z)
        if (d < best) best = d
      }
      return best
    },
  }
}
