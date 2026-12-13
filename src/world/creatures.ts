/**
 * 院子里的活物：鸡、狗、猫、麻雀、蝴蝶。
 *
 * 这些东西每帧都在动，不能进 Batcher——合批之后它们就只剩一个死 Mesh 了。
 * 所以换一条路压开销：
 *   · 零件少：一只鸡 7 个 Mesh，冠 / 喙 / 腿共用同一份 beak 材质
 *   · 几何共享：同种动物的几何只生成一份，所有个体共用顶点数据
 *   · 材质不 clone：全部指向 getMaterials() 里那几份，draw call 不会翻倍
 * 代价是每只动物多几次 draw call，收益是它们能各自转头、摆尾、扇翅膀。
 *
 * 所有随机都来自固定种子的 mulberry32：每次加载院子，鸡走的路线、蝴蝶的轨迹
 * 都一模一样。调光、录片子的时候不会因为随机而白调一遍。
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { M } from './build'
import { getMaterials, type MaterialLib } from './materials'

const TAU = Math.PI * 2

// ---------------------------------------------------------------- 小工具

/** 固定种子的伪随机（mulberry32）。不用 Math.random，是为了可复现 */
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

/** 两角之间的最短差（-PI..PI）。转向必须走这条，不然会甩一整圈 */
function shortestAngle(from: number, to: number): number {
  let d = (to - from) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return d
}

/** 把几何体烘到指定偏移：mesh 的 pivot 就能留在真正的转轴上 */
function shift(geo: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry {
  geo.applyMatrix4(M(x, y, z))
  return geo
}

interface Piece {
  geo: THREE.BufferGeometry
  at?: readonly [number, number, number]
  rot?: readonly [number, number, number]
  scale?: readonly [number, number, number]
}

/** 多个零件烘成一个几何：一个 mesh 出好几个形状，直接省掉 draw call */
function mergePieces(pieces: readonly Piece[]): THREE.BufferGeometry {
  const matrix = new THREE.Matrix4()
  const pos = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const scl = new THREE.Vector3()
  const euler = new THREE.Euler()

  const geos = pieces.map((p) => {
    const a = p.at ?? [0, 0, 0]
    const r = p.rot ?? [0, 0, 0]
    const s = p.scale ?? [1, 1, 1]
    pos.set(a[0], a[1], a[2])
    euler.set(r[0], r[1], r[2])
    quat.setFromEuler(euler)
    scl.set(s[0], s[1], s[2])
    matrix.compose(pos, quat, scl)
    p.geo.applyMatrix4(matrix)
    return p.geo
  })

  const merged = mergeGeometries(geos, false)
  if (!merged) {
    // 只有属性集不一致才会失败，属于构建期错误；线退化成第一个零件，别把整场景搞崩
    console.warn('[creatures] 零件合批失败')
    return geos[0]
  }
  merged.computeBoundingSphere()
  return merged
}

function makeMesh(geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = castShadow
  // 动物太小，自阴影在这个尺度上只会出脏边，索性不吃阴影
  m.receiveShadow = false
  return m
}

// ---------------------------------------------------------------- 鸡

/**
 * 东边的空地：x 6.2..10.3、z 3.5..7.0。
 * 原本想给 z 从 -2 开始，但东厢房（x 8.6 / z -3..3）把北半边全占了，
 * 鸡真按那个范围走会直接穿墙，所以缩到厢房南侧的这块实打实的空地。
 */
const CHICKEN_AREA = { minX: 6.2, maxX: 10.3, minZ: 3.5, maxZ: 7.0 }

/** 脖子枢轴：啄食时整颗头绕它转 */
const CHICKEN_NECK = { y: 0.285, z: 0.125 }
/** 头的中心相对脖子的小偏移：鸡几乎没有脖子，头直接长在胸上 */
const CHICKEN_HEAD_OFF = { y: 0.045, z: 0.03 }

interface ChickenGeos {
  body: THREE.BufferGeometry
  head: THREE.BufferGeometry
  face: THREE.BufferGeometry
  eyes: THREE.BufferGeometry
  tail: THREE.BufferGeometry
  leg: THREE.BufferGeometry
}

function makeChickenGeos(): ChickenGeos {
  const body = new THREE.SphereGeometry(0.16, 10, 8)
  body.scale(1.15, 1.0, 1.5) // 鸡是前后长、左右窄的纺锤形

  const head = new THREE.SphereGeometry(0.075, 10, 8)

  // 冠和喙用同一份 beak 材质：为顶小冠单独开材质，一院子动物就多一组 draw call
  const face = mergePieces([
    { geo: new THREE.BoxGeometry(0.02, 0.05, 0.08), at: [0, 0.08, -0.005] },
    { geo: new THREE.ConeGeometry(0.022, 0.06, 4), rot: [Math.PI / 2, 0, 0], at: [0, -0.012, 0.088] },
  ])

  const eyes = mergePieces([
    { geo: new THREE.SphereGeometry(0.012, 6, 5), at: [0.05, 0.022, 0.048] },
    { geo: new THREE.SphereGeometry(0.012, 6, 5), at: [-0.05, 0.022, 0.048] },
  ])

  // 三根压扁的四棱锥当尾羽，往后上方翘。翘得够陡才露得出身体轮廓
  const tail = mergePieces([
    { geo: new THREE.ConeGeometry(0.05, 0.2, 4), rot: [-0.78, 0, 0.32], scale: [0.45, 1, 1] },
    { geo: new THREE.ConeGeometry(0.055, 0.24, 4), rot: [-0.9, 0, 0], scale: [0.45, 1, 1] },
    { geo: new THREE.ConeGeometry(0.05, 0.2, 4), rot: [-0.78, 0, -0.32], scale: [0.45, 1, 1] },
  ])

  // 腿和脚掌烘在一起：走路时绕髋部整根摆，不用再做脚掌的反向补偿
  const leg = mergePieces([
    { geo: new THREE.CylinderGeometry(0.008, 0.008, 0.09, 5), at: [0, -0.045, 0] },
    { geo: new THREE.BoxGeometry(0.036, 0.012, 0.062), at: [0, -0.09, 0.016] },
  ])

  return { body, head, face, eyes, tail, leg }
}

/** 一只鸡。状态全在实例里，不用全局变量 */
class Chicken {
  readonly root = new THREE.Group()

  private readonly body: THREE.Mesh
  private readonly headPivot: THREE.Group
  private readonly legL: THREE.Mesh
  private readonly legR: THREE.Mesh
  private readonly tail: THREE.Mesh
  private readonly rnd: () => number
  private readonly seed: number

  /** 游走目标点 */
  private tx = 0
  private tz = 0
  private heading: number
  private wantHeading: number
  private speed = 0
  private phase = 0
  private mode: 'walk' | 'peck' = 'walk'
  private timer: number
  private peckDur = 1
  private peckT = 0

  constructor(
    geo: ChickenGeos,
    plumage: THREE.Material,
    mats: MaterialLib,
    rnd: () => number,
    x: number,
    z: number,
    heading: number,
  ) {
    this.rnd = rnd
    this.seed = rnd() * TAU
    this.heading = heading
    this.wantHeading = heading
    this.root.position.set(x, 0, z)
    this.root.rotation.y = heading

    // 身体压在 0.225：底 0.065，腿从 0.10 伸下来正好踩到地面
    this.body = makeMesh(geo.body, plumage)
    this.body.position.y = 0.225
    this.body.rotation.x = 0.14 // 稍微前倾，重心在胸口
    this.root.add(this.body)

    this.tail = makeMesh(geo.tail, plumage)
    this.tail.position.set(0, 0.325, -0.18)
    this.root.add(this.tail)

    this.headPivot = new THREE.Group()
    this.headPivot.position.set(0, CHICKEN_NECK.y, CHICKEN_NECK.z)
    this.root.add(this.headPivot)

    const headMesh = makeMesh(geo.head, plumage)
    const faceMesh = makeMesh(geo.face, mats.beak)
    const eyeMesh = makeMesh(geo.eyes, mats.dark, false)
    for (const m of [headMesh, faceMesh, eyeMesh]) {
      m.position.set(0, CHICKEN_HEAD_OFF.y, CHICKEN_HEAD_OFF.z)
      this.headPivot.add(m)
    }

    this.legL = makeMesh(geo.leg, mats.beak)
    this.legL.position.set(0.05, 0.1, 0.01)
    this.legR = makeMesh(geo.leg, mats.beak)
    this.legR.position.set(-0.05, 0.1, 0.01)
    this.root.add(this.legL)
    this.root.add(this.legR)

    this.pickTarget()
    this.timer = 1 + rnd() * 3
  }

  /** 被别的鸡挤到时让一下路：只改朝向，位置由分离逻辑负责 */
  yieldTo(dx: number, dz: number) {
    if (this.mode !== 'walk') return // 正低头啄食，懒得动
    this.wantHeading = Math.atan2(dx, dz)
  }

  update(dt: number, time: number) {
    this.timer -= dt

    if (this.mode === 'walk') {
      // 走 2~5 秒就停下来啄一阵，这是鸡最有辨识度的节奏
      if (this.timer <= 0) {
        this.mode = 'peck'
        this.peckDur = 0.9 + this.rnd() * 0.9
        this.timer = this.peckDur
        this.peckT = 0
      }
    } else if (this.timer <= 0) {
      this.mode = 'walk'
      this.timer = 2 + this.rnd() * 3
      this.pickTarget()
    }

    const walking = this.mode === 'walk'

    if (walking) {
      const dx = this.tx - this.root.position.x
      const dz = this.tz - this.root.position.z
      if (dx * dx + dz * dz < 0.09) this.pickTarget()
      // 指数逼近，转向是连续的而不是一帧掰过去
      this.heading += shortestAngle(this.heading, this.wantHeading) * Math.min(1, dt * 3.2)
    }

    // 朝着目标偏得太多就先转身，别斜着蹭过去
    const align = Math.cos(shortestAngle(this.heading, this.wantHeading))
    const wantSpeed = walking && align > 0.25 ? 0.34 : 0
    this.speed += (wantSpeed - this.speed) * Math.min(1, dt * 5)
    if (this.speed < 0.004) this.speed = 0

    const step = this.speed * dt
    const nx = this.root.position.x + Math.sin(this.heading) * step
    const nz = this.root.position.z + Math.cos(this.heading) * step
    const cx = THREE.MathUtils.clamp(nx, CHICKEN_AREA.minX, CHICKEN_AREA.maxX)
    const cz = THREE.MathUtils.clamp(nz, CHICKEN_AREA.minZ, CHICKEN_AREA.maxZ)
    const hitEdge = cx !== nx || cz !== nz
    this.root.position.x = cx
    this.root.position.z = cz
    if (hitEdge) this.pickTarget(true) // 贴边了就挑个靠中间的点，别一直蹭墙
    this.root.rotation.y = this.heading

    // ---- 动画 ----
    // 步幅固定，所以相位推进只跟当前速度有关（不会出现原地踏步）
    const stride = this.speed / 0.34
    this.phase += this.speed * 58 * dt

    let bounce = Math.abs(Math.sin(this.phase)) * 0.013 * stride
    let bodyTilt = 0.14
    let headDip = 0
    let headBob = Math.sin(this.phase * 2) * 0.05 * stride
    let lunge = 0

    if (this.mode === 'peck') {
      this.peckT += dt
      const p = THREE.MathUtils.clamp(this.peckT / this.peckDur, 0, 1)
      // 正半波连打三下：啄食是「点一下—抬一下」的急促动作
      const peck = Math.max(0, Math.sin(p * Math.PI * 3))
      headDip = peck * 1.12
      bodyTilt = 0.14 + peck * 0.16
      lunge = peck * 0.022 // 身子跟着往下沉一点，喙才够得着地
      bounce = 0
      headBob = 0
    }

    this.body.position.y = 0.225 - lunge
    this.body.rotation.x = bodyTilt
    this.root.position.y = bounce
    this.headPivot.rotation.x = headDip + headBob
    this.headPivot.position.z = CHICKEN_NECK.z + Math.sin(this.phase * 2) * 0.014 * stride
    this.tail.rotation.y = Math.sin(time * 1.7 + this.seed) * 0.08
    this.tail.rotation.x = -0.06 * stride
    const swing = Math.sin(this.phase) * 0.62 * stride
    this.legL.rotation.x = swing
    this.legR.rotation.x = -swing
  }

  private pickTarget(towardCenter = false) {
    if (towardCenter) {
      this.tx = (CHICKEN_AREA.minX + CHICKEN_AREA.maxX) * 0.5 + (this.rnd() - 0.5) * 1.6
      this.tz = (CHICKEN_AREA.minZ + CHICKEN_AREA.maxZ) * 0.5 + (this.rnd() - 0.5) * 1.2
    } else {
      this.tx = CHICKEN_AREA.minX + this.rnd() * (CHICKEN_AREA.maxX - CHICKEN_AREA.minX)
      this.tz = CHICKEN_AREA.minZ + this.rnd() * (CHICKEN_AREA.maxZ - CHICKEN_AREA.minZ)
    }
    const dx = this.tx - this.root.position.x
    const dz = this.tz - this.root.position.z
    if (dx * dx + dz * dz > 0.01) this.wantHeading = Math.atan2(dx, dz)
  }
}

// ---------------------------------------------------------------- 狗

const DOG_SPOT = { x: -8.5, z: 6.9 }

interface DogGeos {
  body: THREE.BufferGeometry
  head: THREE.BufferGeometry
  ears: THREE.BufferGeometry
  face: THREE.BufferGeometry
  legs: THREE.BufferGeometry
  tail: THREE.BufferGeometry
}

function makeDogGeos(): DogGeos {
  const body = new THREE.SphereGeometry(0.22, 10, 8)
  body.scale(1.0, 0.85, 1.6)

  const head = new THREE.SphereGeometry(0.16, 10, 8)

  // 两只下垂的扁耳朵
  const ears = mergePieces([
    { geo: new THREE.BoxGeometry(0.05, 0.14, 0.1), at: [0.125, -0.02, -0.01], rot: [0.1, 0, -0.3] },
    { geo: new THREE.BoxGeometry(0.05, 0.14, 0.1), at: [-0.125, -0.02, -0.01], rot: [0.1, 0, 0.3] },
  ])

  // 眼睛 + 鼻头，都吃 dark，合成一个 mesh
  const face = mergePieces([
    { geo: new THREE.SphereGeometry(0.018, 6, 5), at: [0.075, 0.035, 0.135] },
    { geo: new THREE.SphereGeometry(0.018, 6, 5), at: [-0.075, 0.035, 0.135] },
    { geo: new THREE.SphereGeometry(0.028, 6, 5), at: [0, -0.02, 0.155], scale: [1.0, 0.8, 0.9] },
  ])

  // 趴着的时候四条腿都折在身子底下：直接摆成横躺的圆柱，静态合成一个 mesh。
  // x 放到 ±0.17，比身体窄处略宽，爪子才从轮廓里露得出来
  const legs = mergePieces([
    { geo: new THREE.CylinderGeometry(0.04, 0.036, 0.24, 6), at: [0.17, 0.055, 0.2], rot: [1.45, 0, 0] },
    { geo: new THREE.CylinderGeometry(0.04, 0.036, 0.24, 6), at: [-0.17, 0.055, 0.2], rot: [1.45, 0, 0] },
    { geo: new THREE.CylinderGeometry(0.042, 0.034, 0.22, 6), at: [0.17, 0.055, -0.18], rot: [-1.5, 0, 0] },
    { geo: new THREE.CylinderGeometry(0.042, 0.034, 0.22, 6), at: [-0.17, 0.055, -0.18], rot: [-1.5, 0, 0] },
  ])

  // 尾巴几何往上烘一截，pivot 落在尾根，扫尾巴才好摆
  const tail = shift(new THREE.CylinderGeometry(0.018, 0.028, 0.26, 6), 0, 0.13, 0)

  return { body, head, ears, face, legs, tail }
}

/** 一条趴在西南墙根的土狗。大部分时间不动，靠呼吸和偶尔的抬头、扫尾活着 */
class Dog {
  readonly root = new THREE.Group()

  private readonly body: THREE.Mesh
  private readonly headPivot: THREE.Group
  private readonly tailPivot: THREE.Group
  private readonly rnd: () => number
  private readonly seed: number

  private lookTimer = 4
  private lookT = -1
  private wagTimer = 5
  private wagT = -1

  constructor(geo: DogGeos, mats: MaterialLib, rnd: () => number, x: number, z: number, heading: number) {
    this.rnd = rnd
    this.seed = rnd() * TAU
    this.root.position.set(x, 0, z)
    this.root.rotation.y = heading

    this.body = makeMesh(geo.body, mats.fur)
    this.body.position.y = 0.19
    this.root.add(this.body)

    const legs = makeMesh(geo.legs, mats.fur)
    this.root.add(legs)

    // 脖子枢轴抬高一点：抬头时整颗头绕着肩走
    this.headPivot = new THREE.Group()
    this.headPivot.position.set(0, 0.2, 0.3)
    this.root.add(this.headPivot)

    const head = makeMesh(geo.head, mats.fur)
    head.position.set(0, 0.08, 0.06)
    this.headPivot.add(head)

    const ears = makeMesh(geo.ears, mats.fur)
    ears.position.set(0, 0.08, 0.06)
    this.headPivot.add(ears)

    const face = makeMesh(geo.face, mats.dark, false)
    face.position.set(0, 0.08, 0.06)
    this.headPivot.add(face)

    this.tailPivot = new THREE.Group()
    this.tailPivot.position.set(0, 0.22, -0.33)
    this.root.add(this.tailPivot)

    const tail = makeMesh(geo.tail, mats.fur)
    tail.rotation.x = -2.2 // 往后下方垂，尾尖快搭在地上
    this.tailPivot.add(tail)
  }

  update(dt: number, time: number) {
    // 呼吸：只是胸腹微微起伏，幅度小到要盯着看才发现
    this.body.scale.y = 1 + Math.sin(time * 1.4 + this.seed) * 0.022

    // 10~20 秒抬一次头，转头看一眼院子，再趴回去
    this.lookTimer -= dt
    if (this.lookTimer <= 0 && this.lookT < 0) {
      this.lookT = 0
      this.lookTimer = 10 + this.rnd() * 10
    }

    let lift = 0
    let turn = 0
    if (this.lookT >= 0) {
      this.lookT += dt
      const p = this.lookT / 2.4
      if (p >= 1) {
        this.lookT = -1
      } else {
        const k = Math.sin(p * Math.PI) // 0→1→0：抬起、看、放下
        lift = k * 0.42
        turn = Math.sin(p * Math.PI * 2) * 0.32 * k
      }
    }
    this.headPivot.rotation.x = -lift
    this.headPivot.rotation.y = turn

    // 尾巴偶尔扫两下，扫完自然衰减
    this.wagTimer -= dt
    if (this.wagTimer <= 0 && this.wagT < 0) {
      this.wagT = 0
      this.wagTimer = 7 + this.rnd() * 9
    }
    let wag = 0
    if (this.wagT >= 0) {
      this.wagT += dt
      const p = this.wagT / 1.4
      if (p >= 1) this.wagT = -1
      else wag = Math.sin(this.wagT * 24) * (1 - p) * 0.34
    }
    this.tailPivot.rotation.y = wag
  }
}

// ---------------------------------------------------------------- 猫

/**
 * 东厢房正脊的位置：屋脊在 x = 8.6，高 = 檐 2.6 + 台 0.3 + 坡高 1.1 = 4.0。
 * 猫肚皮贴着脊线，所以根节点就放在 4.0。
 */
const CAT_SPOT = { x: 8.6, y: 4.0, z: 0 }

interface CatGeos {
  body: THREE.BufferGeometry
  head: THREE.BufferGeometry
  ears: THREE.BufferGeometry
  eyes: THREE.BufferGeometry
  tail: THREE.BufferGeometry
}

function makeCatGeos(): CatGeos {
  const body = new THREE.SphereGeometry(0.13, 10, 8)
  body.scale(1.0, 0.8, 1.7)

  const head = new THREE.SphereGeometry(0.09, 10, 8)

  // 两只小三角耳。和头同材质，但留成单独 mesh 就是为了能自己抖一下
  const ears = mergePieces([
    { geo: new THREE.ConeGeometry(0.03, 0.055, 4), at: [0.045, 0, 0], rot: [-0.15, 0.4, 0] },
    { geo: new THREE.ConeGeometry(0.03, 0.055, 4), at: [-0.045, 0, 0], rot: [-0.15, -0.4, 0] },
  ])

  const eyes = mergePieces([
    { geo: new THREE.SphereGeometry(0.014, 6, 5), at: [0.042, 0.015, 0.072] },
    { geo: new THREE.SphereGeometry(0.014, 6, 5), at: [-0.042, 0.015, 0.072] },
  ])

  const tail = shift(new THREE.CylinderGeometry(0.011, 0.016, 0.28, 6), 0, 0.14, 0)

  return { body, head, ears, eyes, tail }
}

/** 趴在屋脊上的灰猫：几乎不动，尾巴慢慢摆，耳朵偶尔抖 */
class Cat {
  readonly root = new THREE.Group()

  private readonly body: THREE.Mesh
  private readonly ears: THREE.Mesh
  private readonly tailPivot: THREE.Group
  private readonly rnd: () => number

  private earTimer = 2
  private earT = -1

  constructor(geo: CatGeos, mats: MaterialLib, rnd: () => number) {
    this.rnd = rnd
    this.root.position.set(CAT_SPOT.x, CAT_SPOT.y, CAT_SPOT.z)

    this.body = makeMesh(geo.body, mats.furGray)
    this.body.position.y = 0.104 // 球半径 0.13 × 压扁 0.8
    this.root.add(this.body)

    const head = makeMesh(geo.head, mats.furGray)
    head.position.set(0, 0.155, 0.185)
    this.root.add(head)

    this.ears = makeMesh(geo.ears, mats.furGray)
    this.ears.position.set(0, 0.245, 0.175)
    this.root.add(this.ears)

    const eyes = makeMesh(geo.eyes, mats.dark, false)
    eyes.position.set(0, 0.155, 0.185)
    this.root.add(eyes)

    this.tailPivot = new THREE.Group()
    this.tailPivot.position.set(0, 0.07, -0.19)
    this.root.add(this.tailPivot)

    const tail = makeMesh(geo.tail, mats.furGray)
    tail.rotation.x = -1.45 // 顺着屋脊往后躺
    this.tailPivot.add(tail)
  }

  update(dt: number, time: number) {
    this.body.scale.y = 1 + Math.sin(time * 1.1 + 0.7) * 0.03

    // 尾巴：根节点绕 Y 慢慢扫，幅度 0.5 弧度，够慢才像猫
    this.tailPivot.rotation.y = Math.sin(time * 0.6) * 0.5

    this.earTimer -= dt
    if (this.earTimer <= 0 && this.earT < 0) {
      this.earT = 0
      this.earTimer = 3 + this.rnd() * 6
    }
    let twitch = 0
    if (this.earT >= 0) {
      this.earT += dt
      if (this.earT > 0.5) this.earT = -1
      else twitch = Math.sin(this.earT * 60) * Math.exp(-this.earT * 6) * 0.3
    }
    this.ears.rotation.z = twitch
  }
}

// ---------------------------------------------------------------- 麻雀

interface SparrowGeos {
  body: THREE.BufferGeometry
  head: THREE.BufferGeometry
  tail: THREE.BufferGeometry
  wingL: THREE.BufferGeometry
  wingR: THREE.BufferGeometry
}

function makeSparrowGeos(): SparrowGeos {
  const body = new THREE.SphereGeometry(0.045, 10, 8)
  body.scale(1, 0.9, 1.3)

  const head = new THREE.SphereGeometry(0.03, 8, 6)

  const tail = new THREE.BoxGeometry(0.03, 0.006, 0.07)

  // 翅膀的 pivot 要落在肩（身体侧面），所以几何先往外挪半片宽度
  const wingR = shift(new THREE.BoxGeometry(0.06, 0.006, 0.075), 0.03, 0, 0)
  const wingL = shift(new THREE.BoxGeometry(0.06, 0.006, 0.075), -0.03, 0, 0)

  return { body, head, tail, wingL, wingR }
}

/** 停在墙头 / 晾衣绳上的麻雀：隔一会儿跳一下、转个身，偶尔扑两下翅膀 */
class Sparrow {
  readonly root = new THREE.Group()

  private readonly wingL: THREE.Mesh
  private readonly wingR: THREE.Mesh
  private readonly baseY: number
  private readonly rnd: () => number

  private heading: number
  private wantHeading: number
  private hopTimer: number
  private hopT = -1
  private hopTurned = false
  private flapTimer: number
  private flapT = -1

  constructor(
    geo: SparrowGeos,
    mats: MaterialLib,
    rnd: () => number,
    x: number,
    y: number,
    z: number,
    heading: number,
  ) {
    this.rnd = rnd
    this.baseY = y
    this.heading = heading
    this.wantHeading = heading
    this.hopTimer = 0.6 + rnd() * 1.4
    this.flapTimer = 4 + rnd() * 6
    this.root.position.set(x, y, z)
    this.root.rotation.y = heading

    // 身体压到刚好坐在墙头：下半球就藏进墙帽里，看不出没做脚
    const body = makeMesh(geo.body, mats.fur)
    body.position.y = 0.041
    this.root.add(body)

    const head = makeMesh(geo.head, mats.fur)
    head.position.set(0, 0.075, 0.045)
    this.root.add(head)

    const tail = makeMesh(geo.tail, mats.fur)
    tail.position.set(0, 0.045, -0.075)
    tail.rotation.x = 0.3
    this.root.add(tail)

    const wingR = makeMesh(geo.wingR, mats.furGray, false)
    wingR.position.set(0.042, 0.045, 0)
    this.wingR = wingR
    this.root.add(wingR)

    const wingL = makeMesh(geo.wingL, mats.furGray, false)
    wingL.position.set(-0.042, 0.045, 0)
    this.wingL = wingL
    this.root.add(wingL)
  }

  update(dt: number) {
    // ---- 跳 ----
    this.hopTimer -= dt
    if (this.hopTimer <= 0 && this.hopT < 0 && this.flapT < 0) {
      this.hopT = 0
      this.hopTurned = false
      this.hopTimer = 1 + this.rnd() * 1.5
    }

    let hop = 0
    if (this.hopT >= 0) {
      this.hopT += dt
      const p = this.hopT / 0.26
      if (p >= 1) {
        this.hopT = -1
      } else {
        hop = Math.sin(p * Math.PI) * 0.055
        // 跳到最高点时换条腿使劲，顺手转个身
        if (!this.hopTurned && p > 0.5) {
          this.hopTurned = true
          this.wantHeading += (this.rnd() > 0.5 ? 1 : -1) * (Math.PI / 2 + this.rnd() * Math.PI * 0.5)
        }
      }
    }

    // 转身用逼近，不要一帧掰过去
    this.heading += shortestAngle(this.heading, this.wantHeading) * Math.min(1, dt * 14)
    this.root.position.y = this.baseY + hop
    this.root.rotation.y = this.heading

    // ---- 扑翅 ----
    this.flapTimer -= dt
    if (this.flapTimer <= 0 && this.flapT < 0 && this.hopT < 0) {
      this.flapT = 0
      this.flapTimer = 5 + this.rnd() * 8
    }

    let flap = 1.32 // 收翅：贴着身体立起来，大部分时候是看不见的
    if (this.flapT >= 0) {
      this.flapT += dt
      if (this.flapT > 0.7) {
        this.flapT = -1
      } else {
        flap = 0.72 + Math.cos(this.flapT * 30) * 0.62
      }
    }
    this.wingR.rotation.z = flap
    this.wingL.rotation.z = -flap
  }
}

// ---------------------------------------------------------------- 蝴蝶

interface ButterflyParams {
  /** 李萨如轨迹的中心与振幅 */
  cx: number
  cz: number
  cy: number
  ax: number
  az: number
  ay: number
  /** 两个方向上的角频率：互质一点，轨迹才不会很快重复 */
  w1: number
  w2: number
  phase: number
}

function makeButterflyWing(sign: 1 | -1): THREE.BufferGeometry {
  // 用压扁的球而不是 CircleGeometry：单面圆片从下面看会直接消失，
  // 压扁的球有两面，又不额外占材质
  const g = new THREE.SphereGeometry(0.05, 8, 4)
  g.scale(1, 0.14, 0.68)
  return shift(g, sign * 0.048, 0, 0)
}

/** 一只蝴蝶：轨迹是解析的，所以永远不会瞬移，也不需要靠 lerp 修抖动 */
class Butterfly {
  readonly root = new THREE.Group()

  private readonly wingL: THREE.Mesh
  private readonly wingR: THREE.Mesh
  private readonly p: ButterflyParams
  private heading = 0

  constructor(
    geoR: THREE.BufferGeometry,
    geoL: THREE.BufferGeometry,
    mat: THREE.Material,
    p: ButterflyParams,
  ) {
    this.p = p
    // 先偏航再俯仰，爬升时的抬头才不会歪
    this.root.rotation.order = 'YXZ'

    this.wingR = makeMesh(geoR, mat, false)
    this.wingL = makeMesh(geoL, mat, false)
    this.root.add(this.wingR)
    this.root.add(this.wingL)

    this.root.position.set(p.cx, p.cy, p.cz)
  }

  private sampleX(t: number) {
    return this.p.cx + this.p.ax * Math.sin(t * this.p.w1 + this.p.phase)
  }
  private sampleZ(t: number) {
    return this.p.cz + this.p.az * Math.sin(t * this.p.w2 + this.p.phase * 1.7 + 1.3)
  }
  private sampleY(t: number) {
    return this.p.cy + this.p.ay * Math.sin(t * 0.9 + this.p.phase * 2.3)
  }

  update(dt: number, time: number) {
    const x = this.sampleX(time)
    const y = this.sampleY(time)
    const z = this.sampleZ(time)
    this.root.position.set(x, y, z)

    // 朝向用有限差分取速度方向，比记上一帧位置稳
    const e = 0.06
    const vx = this.sampleX(time + e) - x
    const vz = this.sampleZ(time + e) - z
    const vy = this.sampleY(time + e) - y
    if (vx * vx + vz * vz > 1e-10) {
      this.heading += shortestAngle(this.heading, Math.atan2(vx, vz)) * Math.min(1, dt * 8)
    }
    this.root.rotation.y = this.heading
    this.root.rotation.x = -THREE.MathUtils.clamp(vy * 5, -0.45, 0.45)

    // 扇翅：只有 0.15~1.0 这一段，翅膀基本不会穿到肚子底下
    const flap = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(time * 22 + this.p.phase * 3))
    this.wingR.rotation.z = flap
    this.wingL.rotation.z = -flap
  }
}

// ---------------------------------------------------------------- 组装

export function buildCreatures(): {
  group: THREE.Group
  update: (dt: number, time: number) => void
} {
  const mats = getMaterials()
  const group = new THREE.Group()
  group.name = 'creatures'

  const rnd = mulberry32(20240521)

  // ---- 鸡：两只白的、一只褐的 ----
  const chickenGeos = makeChickenGeos()
  const plumage = [mats.chickenWhite, mats.chickenWhite, mats.chickenBrown]
  const chickenSpawn: readonly (readonly [number, number])[] = [
    [7.1, 4.5],
    [9.3, 5.5],
    [8.2, 6.4],
  ]
  const chickens = chickenSpawn.map(([x, z], i) => {
    const c = new Chicken(chickenGeos, plumage[i], mats, rnd, x, z, i * 2.1 + 0.4)
    group.add(c.root)
    return c
  })

  // ---- 狗：趴在西南墙根，脸朝院子 ----
  const dogHeading = Math.atan2(0 - DOG_SPOT.x, 2 - DOG_SPOT.z)
  const dog = new Dog(makeDogGeos(), mats, rnd, DOG_SPOT.x, DOG_SPOT.z, dogHeading)
  group.add(dog.root)

  // ---- 猫：东厢房屋脊上 ----
  const cat = new Cat(makeCatGeos(), mats, rnd)
  group.add(cat.root)

  // ---- 麻雀：两只在院墙帽上，一只蹲晾衣绳 ----
  const sparrowGeos = makeSparrowGeos()
  const WALL_CAP_TOP = 2.32 // 墙 2.2 + 压顶砖 0.12
  const sparrowSpots: readonly {
    x: number
    y: number
    z: number
    ry: number
  }[] = [
    { x: -11, y: WALL_CAP_TOP, z: 1.4, ry: Math.PI / 2 },
    { x: -11, y: WALL_CAP_TOP, z: 3.1, ry: Math.PI / 2 + 0.5 },
    // 晾衣绳在 x = -4.3 处的实际高度（绳从 2.0 缓降到 1.95）
    { x: -4.3, y: 1.968, z: 8.6, ry: -Math.PI / 2 },
  ]
  const sparrows: Sparrow[] = []
  for (const s of sparrowSpots) {
    const b = new Sparrow(sparrowGeos, mats, rnd, s.x, s.y, s.z, s.ry)
    group.add(b.root)
    sparrows.push(b)
  }

  // ---- 蝴蝶：两只白的、一只黄的 ----
  const wingR = makeButterflyWing(1)
  const wingL = makeButterflyWing(-1)
  const butterflyMats = [mats.flower, mats.flower, mats.flowerYellow]
  const butterflyPaths: readonly Omit<ButterflyParams, 'phase'>[] = [
    { cx: 0, cz: 3, cy: 1.05, ax: 3.4, az: 3.6, ay: 0.32, w1: 0.31, w2: 0.23 },
    { cx: 2.8, cz: 5.6, cy: 1.2, ax: 1.6, az: 1.4, ay: 0.25, w1: 0.42, w2: 0.29 },
    // 这只在石桌上方绕圈，高度压在桌面上方 8 公分之上
    { cx: -2.6, cz: 1.2, cy: 1.15, ax: 1.9, az: 1.6, ay: 0.28, w1: 0.27, w2: 0.37 },
  ]
  const butterflies = butterflyPaths.map((p, i) => {
    const b = new Butterfly(wingR, wingL, butterflyMats[i], { ...p, phase: i * 2.1 })
    group.add(b.root)
    return b
  })

  const critters: { update: (dt: number, time: number) => void }[] = [
    ...chickens,
    dog,
    cat,
    ...sparrows,
    ...butterflies,
  ]

  const update = (dt: number, time: number) => {
    // 鸡互相让路：三只挤成一坨会很假，这里做个很轻的分离
    for (let i = 0; i < chickens.length; i++) {
      for (let j = i + 1; j < chickens.length; j++) {
        const a = chickens[i].root.position
        const b = chickens[j].root.position
        const dx = b.x - a.x
        const dz = b.z - a.z
        const d2 = dx * dx + dz * dz
        const minD = 0.36
        if (d2 > 1e-6 && d2 < minD * minD) {
          const d = Math.sqrt(d2)
          const push = (minD - d) * 0.5
          const nx = dx / d
          const nz = dz / d
          a.x -= nx * push
          a.z -= nz * push
          b.x += nx * push
          b.z += nz * push
          chickens[i].yieldTo(-nx, -nz)
          chickens[j].yieldTo(nx, nz)
        }
      }
    }

    for (const c of critters) c.update(dt, time)
  }

  return { group, update }
}
