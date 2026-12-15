/**
 * 玩家角色：一个一年级男孩。
 *
 * 身体用 LatheGeometry 车出轮廓，所以有胯、有腰、有胸、有肩。
 * 四肢分上臂/前臂/手、大腿/小腿/脚，有肘有膝的转折。
 *
 * 动作分两层：
 *   1. 基础层——走、跑、待机呼吸，每帧算出来
 *   2. 动作层——喝水、挥竿、坐下、躺下、蹲、招手……按进度覆盖到关节上
 * 两层用指数插值混合，所以切换动作不会有跳帧感。
 */
import * as THREE from 'three'
import type { BoxCollider } from './world/courtyard'

export interface InputState {
  forward: number
  right: number
  jump: boolean
  run: boolean
}

export type ActionName =
  | 'drink'
  | 'swing'
  | 'sit'
  | 'lie'
  | 'squat'
  | 'wave'
  | 'eat'
  | 'point'
  | 'climb'

const GRAVITY = 22
const WALK_SPEED = 1.9
const RUN_SPEED = 3.6
const JUMP_SPEED = 5.2
const RADIUS = 0.28

/** 躯干轮廓：半径随高度的变化，这是「有个人样」的关键 */
const TORSO_PROFILE: [number, number][] = [
  [0.148, 0.0],
  [0.164, 0.05],
  [0.17, 0.13],
  [0.166, 0.21],
  [0.159, 0.29],
  [0.149, 0.36],
  [0.137, 0.41],
  [0.119, 0.45],
  [0.086, 0.48],
  [0.062, 0.5],
]

/** 一整套关节角度。所有动作最后都归到这一个结构上，方便混合 */
interface Pose {
  hipY: number
  hipPitch: number
  torsoPitch: number
  torsoYaw: number
  headPitch: number
  headYaw: number
  armLX: number
  armRX: number
  armLZ: number
  armRZ: number
  legLX: number
  legRX: number
}

const BASE_POSE: Pose = {
  hipY: 0.46,
  hipPitch: 0,
  torsoPitch: 0,
  torsoYaw: 0,
  headPitch: 0,
  headYaw: 0,
  armLX: 0,
  armRX: 0,
  armLZ: 0.07,
  armRZ: -0.07,
  legLX: 0,
  legRX: 0,
}

const ease = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x
  return t * t * (3 - 2 * t)
}

/**
 * 每个动作在进度 t（0~1）时的关节覆盖值。
 * 只返回要改的字段，其余沿用基础姿态。
 */
function actionPose(name: ActionName, t: number): Partial<Pose> {
  switch (name) {
    // 喝水：抬手 → 仰头 → 放下
    case 'drink': {
      const raise = t < 0.22 ? ease(t / 0.22) : t > 0.78 ? 1 - ease((t - 0.78) / 0.22) : 1
      const drinking = t > 0.22 && t < 0.78 ? 1 : 0
      return {
        armRX: -2.2 * raise,
        armRZ: -0.16 * raise,
        armLX: 0.12 * raise,
        headPitch: -0.36 * drinking,
        torsoPitch: -0.06 * raise,
      }
    }
    // 打枣：举竿 → 挥下 → 收回
    case 'swing': {
      const up = t < 0.34 ? ease(t / 0.34) : t < 0.5 ? 1 - ease((t - 0.34) / 0.16) : 0
      const down = t >= 0.34 && t < 0.52 ? ease((t - 0.34) / 0.18) : t >= 0.52 ? 1 - ease((t - 0.52) / 0.48) : 0
      return {
        armRX: -2.75 * up + 0.45 * down,
        armLX: -1.5 * up + 0.25 * down,
        torsoPitch: -0.14 * up + 0.3 * down,
        torsoYaw: 0.14 * up - 0.18 * down,
        headPitch: -0.18 * up + 0.1 * down,
      }
    }
    // 坐：大腿放平，身体降低
    case 'sit':
      return {
        hipY: 0.27,
        legLX: -1.45,
        legRX: -1.45,
        torsoPitch: 0.07,
        armLX: -0.32,
        armRX: -0.32,
        armLZ: 0.14,
        armRZ: -0.14,
        headPitch: 0.04,
      }
    // 躺：整个身体倒下去
    case 'lie':
      return {
        hipY: 0.17,
        hipPitch: -Math.PI / 2,
        legLX: -0.05,
        legRX: 0.05,
        armLZ: 0.55,
        armRZ: -0.55,
        headPitch: 0.32,
      }
    // 蹲：膝盖弯，身子前倾
    case 'squat':
      return {
        hipY: 0.29,
        legLX: -1.15,
        legRX: -1.15,
        torsoPitch: 0.22,
        armLX: -0.55,
        armRX: -0.55,
        headPitch: -0.1,
      }
    // 招手
    case 'wave': {
      const w = Math.sin(t * Math.PI * 6) * 0.32
      return { armRX: -2.45, armRZ: -0.55 + w, headPitch: -0.06 }
    }
    // 吃：手送到嘴边，小口嚼
    case 'eat': {
      const r = t < 0.2 ? ease(t / 0.2) : t > 0.85 ? 1 - ease((t - 0.85) / 0.15) : 1
      const chew = Math.sin(t * Math.PI * 12) * 0.05
      return {
        armRX: -1.85 * r,
        armRZ: -0.32 * r,
        armLX: 0.1 * r,
        headPitch: -0.1 + chew,
      }
    }
    // 指
    case 'point':
      return { armRX: -1.5, armRZ: -0.05, headPitch: -0.06, torsoYaw: -0.1 }
    // 爬：手脚交替
    case 'climb': {
      const p = Math.sin(t * Math.PI * 4)
      return {
        armLX: -2.3 - p * 0.45,
        armRX: -2.3 + p * 0.45,
        legLX: -0.85 - p * 0.35,
        legRX: -0.85 + p * 0.35,
        torsoPitch: -0.16,
        headPitch: -0.2,
      }
    }
    default:
      return {}
  }
}

export class Player {
  readonly root = new THREE.Group()

  private hips = new THREE.Group()
  private torso = new THREE.Group()
  private head = new THREE.Group()
  private legL = new THREE.Group()
  private legR = new THREE.Group()
  private armL = new THREE.Group()
  private armR = new THREE.Group()

  private velocity = new THREE.Vector3()
  private y = 0
  private vy = 0
  private onGround = true
  private facing = Math.PI
  private walkPhase = 0
  private idleTime = 0
  private speed2D = 0
  private landingSquash = 0

  /** 当前动作 */
  private action: { name: ActionName; t: number; dur: number; hold: boolean } | null = null
  /** 动作姿态的混合权重，0 = 完全是基础姿态 */
  private actionWeight = 0
  /** 正在播动作（锁移动） */
  private actionLock = false
  /** 上一次 sin(walkPhase) 的符号，用来判断脚落地 */
  private stepSign = 0

  // ---- 给音效用的钩子，不设就是静音 ----
  /** 脚落在地上，参数是跑步权重 0~1 */
  onFootstep?: (run: number) => void
  onJump?: () => void
  /** 落地，参数是落地力度 0~1 */
  onLand?: (strength: number) => void
  /** 开始播一个动作 */
  onAction?: (name: ActionName) => void

  constructor() {
    this.root.name = 'player'
    this.build()
    this.root.rotation.y = this.facing
  }

  private build() {
    const skin = new THREE.MeshStandardMaterial({ color: 0xdcae8a, roughness: 0.86 })
    const shirt = new THREE.MeshStandardMaterial({ color: 0x7b98ad, roughness: 0.92 })
    const collar = new THREE.MeshStandardMaterial({ color: 0x5c7688, roughness: 0.92 })
    const pants = new THREE.MeshStandardMaterial({ color: 0x3f4d5e, roughness: 0.93 })
    const hair = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.88 })
    const shoe = new THREE.MeshStandardMaterial({ color: 0x2b2723, roughness: 0.8 })
    const sock = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.95 })

    const add = (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x = 0,
      y = 0,
      z = 0,
    ) => {
      const m = new THREE.Mesh(geo, mat)
      m.position.set(x, y, z)
      m.castShadow = true
      m.receiveShadow = false
      parent.add(m)
      return m
    }

    this.hips.position.y = 0.46
    this.root.add(this.hips)

    this.torso.position.y = 0
    this.hips.add(this.torso)

    const profile = TORSO_PROFILE.map(([r, h]) => new THREE.Vector2(r, h))
    const torsoGeo = new THREE.LatheGeometry(profile, 16)
    torsoGeo.scale(1, 1, 0.74)
    torsoGeo.computeVertexNormals()
    add(this.torso, torsoGeo, shirt)

    const hemGeo = new THREE.CylinderGeometry(0.163, 0.166, 0.05, 16)
    hemGeo.scale(1, 1, 0.76)
    add(this.torso, hemGeo, shirt, 0, 0.015, 0)

    const collarGeo = new THREE.CylinderGeometry(0.072, 0.086, 0.035, 14)
    collarGeo.scale(1, 1, 0.8)
    add(this.torso, collarGeo, collar, 0, 0.487, 0)

    add(this.torso, new THREE.CylinderGeometry(0.052, 0.058, 0.06, 12), skin, 0, 0.53, 0)

    this.head.position.y = 0.595
    this.torso.add(this.head)

    const headGeo = new THREE.SphereGeometry(0.106, 20, 16)
    headGeo.scale(1, 1.06, 1.0)
    add(this.head, headGeo, skin)

    const hairGeo = new THREE.SphereGeometry(0.112, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58)
    hairGeo.scale(1, 1.06, 1.0)
    add(this.head, hairGeo, hair, 0, 0.008, 0)

    const backHair = new THREE.SphereGeometry(0.109, 18, 12, Math.PI, Math.PI, Math.PI * 0.18, Math.PI * 0.6)
    backHair.scale(1, 1.05, 1.0)
    add(this.head, backHair, hair, 0, 0.004, 0)

    for (const ex of [-0.103, 0.103]) {
      const earGeo = new THREE.SphereGeometry(0.026, 8, 8)
      earGeo.scale(0.5, 1.0, 0.75)
      add(this.head, earGeo, skin, ex, -0.008, 0)
    }

    const noseGeo = new THREE.SphereGeometry(0.019, 8, 8)
    noseGeo.scale(0.85, 1.0, 1.1)
    add(this.head, noseGeo, skin, 0, -0.013, 0.103)

    for (const ex of [-0.041, 0.041]) {
      add(this.head, new THREE.SphereGeometry(0.016, 8, 8), hair, ex, 0.011, 0.097)
    }

    this.legL.position.set(-0.073, 0.01, 0)
    this.legR.position.set(0.073, 0.01, 0)
    this.hips.add(this.legL, this.legR)

    for (const leg of [this.legL, this.legR]) {
      add(leg, new THREE.CylinderGeometry(0.064, 0.058, 0.22, 12), pants, 0, -0.11, 0)
      add(leg, new THREE.SphereGeometry(0.058, 10, 8), pants, 0, -0.22, 0)
      add(leg, new THREE.CylinderGeometry(0.05, 0.043, 0.18, 12), pants, 0, -0.31, 0)
      add(leg, new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10), sock, 0, -0.4, 0)
      add(leg, new THREE.BoxGeometry(0.088, 0.055, 0.185), shoe, 0, -0.442, 0.028)
    }

    this.armL.position.set(-0.166, 0.415, 0)
    this.armR.position.set(0.166, 0.415, 0)
    this.torso.add(this.armL, this.armR)

    for (const arm of [this.armL, this.armR]) {
      add(arm, new THREE.SphereGeometry(0.05, 10, 8), shirt, 0, 0, 0)
      add(arm, new THREE.CylinderGeometry(0.041, 0.046, 0.2, 10), shirt, 0, -0.105, 0)
      add(arm, new THREE.SphereGeometry(0.042, 10, 8), shirt, 0, -0.208, 0)
      add(arm, new THREE.CylinderGeometry(0.035, 0.04, 0.17, 10), skin, 0, -0.3, 0)
      const handGeo = new THREE.SphereGeometry(0.043, 10, 8)
      handGeo.scale(0.85, 1.15, 0.7)
      add(arm, handGeo, skin, 0, -0.4, 0.008)
    }
  }

  get position(): THREE.Vector3 {
    return new THREE.Vector3(this.root.position.x, this.y, this.root.position.z)
  }

  /** 存档要记朝向，重新进游戏时脸朝哪边得一样 */
  get facingAngle(): number {
    return this.facing
  }

  /** 只改朝向，不动位置（第一/第三视角切换时用） */
  setFacing(angle: number) {
    this.facing = angle
    this.root.rotation.y = angle
  }

  get busy(): boolean {
    return this.actionLock
  }

  setPosition(x: number, z: number, facing = Math.PI) {
    this.root.position.set(x, 0, z)
    this.y = 0
    this.vy = 0
    this.facing = facing
    this.root.rotation.y = facing
  }

  /**
   * 播一个动作。
   * @param hold true 表示一直保持到玩家移动（坐下、躺下用这个）
   */
  playAction(name: ActionName, dur = 1.2, hold = false) {
    this.action = { name, t: 0, dur, hold }
    this.actionLock = !hold
    this.onAction?.(name)
  }

  stopAction() {
    this.action = null
    this.actionLock = false
  }

  update(
    dt: number,
    input: InputState,
    cameraYaw: number,
    colliders: BoxCollider[],
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  ) {
    // ---- 动作推进 ----
    if (this.action) {
      this.action.t += dt
      const p = this.action.t / this.action.dur
      if (!this.action.hold && p >= 1) {
        this.action = null
        this.actionLock = false
      }
    }

    // 坐下/躺下时，一按方向键就起身
    const wantsMove = input.forward !== 0 || input.right !== 0
    if (this.action?.hold && wantsMove) {
      this.action = null
      this.actionLock = false
    }

    const want = new THREE.Vector3(input.right, 0, -input.forward)
    if (want.lengthSq() > 0.0001) want.normalize()
    want.applyAxisAngle(new THREE.Vector3(0, 1, 0), cameraYaw)

    const locked = this.actionLock
    const targetSpeed = locked ? 0 : input.run ? RUN_SPEED : WALK_SPEED
    const targetVel = want.multiplyScalar(targetSpeed)

    const accel = this.onGround ? 12 : 4
    this.velocity.x += (targetVel.x - this.velocity.x) * Math.min(1, accel * dt)
    this.velocity.z += (targetVel.z - this.velocity.z) * Math.min(1, accel * dt)

    this.speed2D = Math.hypot(this.velocity.x, this.velocity.z)

    if (input.jump && this.onGround && !locked) {
      this.vy = JUMP_SPEED
      this.onGround = false
      this.onJump?.()
    }
    this.vy -= GRAVITY * dt
    this.y += this.vy * dt
    if (this.y <= 0) {
      if (!this.onGround && this.vy < -1.5) {
        this.onLand?.(Math.min(1, -this.vy / JUMP_SPEED))
      }
      if (!this.onGround && this.vy < -3) this.landingSquash = Math.min(0.5, -this.vy * 0.05)
      this.y = 0
      this.vy = 0
      this.onGround = true
    }

    const next = new THREE.Vector3(
      this.root.position.x + this.velocity.x * dt,
      0,
      this.root.position.z + this.velocity.z * dt,
    )
    resolveCollisions(next, RADIUS, colliders)
    next.x = Math.min(bounds.maxX, Math.max(bounds.minX, next.x))
    next.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, next.z))
    this.root.position.x = next.x
    this.root.position.z = next.z
    this.root.position.y = this.y

    if (this.speed2D > 0.25) {
      const target = Math.atan2(this.velocity.x, this.velocity.z)
      this.facing = lerpAngle(this.facing, target, Math.min(1, 12 * dt))
    }
    this.root.rotation.y = this.facing

    this.animate(dt)
  }

  private animate(dt: number) {
    const moving = this.speed2D > 0.2
    const runBlend = Math.min(1, Math.max(0, (this.speed2D - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)))

    if (moving) this.walkPhase += dt * (7.5 + runBlend * 4.5)
    else this.walkPhase += dt * 2
    this.idleTime += dt

    // 脚落地：sin(walkPhase) 每过一次零点就是一步，节拍完全跟着腿走
    const sign = Math.sin(this.walkPhase) >= 0 ? 1 : -1
    if (sign !== this.stepSign) {
      this.stepSign = sign
      if (moving && this.onGround) this.onFootstep?.(runBlend)
    }

    this.landingSquash *= Math.pow(0.001, dt)

    // ---- 基础姿态：走 / 跑 / 待机 ----
    const amp = moving ? 0.42 + runBlend * 0.34 : 0.03
    const swing = Math.sin(this.walkPhase) * amp
    const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * (0.022 + runBlend * 0.018) : 0
    const breathe = moving ? 0 : Math.sin(this.idleTime * 1.6) * 0.006

    const base: Pose = {
      ...BASE_POSE,
      hipY: 0.46 + bob - this.landingSquash * 0.1 + breathe,
      torsoPitch: moving ? -0.06 - runBlend * 0.12 : 0,
      headYaw: moving ? 0 : Math.sin(this.idleTime * 0.45) * 0.18,
      headPitch: moving ? 0 : Math.sin(this.idleTime * 0.9) * 0.02,
      legLX: swing,
      legRX: -swing,
      armLX: -swing * 0.85,
      armRX: swing * 0.85,
      armLZ: moving ? 0.1 + runBlend * 0.1 : 0.07,
      armRZ: -(moving ? 0.1 + runBlend * 0.1 : 0.07),
    }

    if (!this.onGround) {
      const air = Math.min(1, Math.abs(this.vy) / JUMP_SPEED)
      base.legLX = -0.5 * air
      base.legRX = 0.28 * air
      base.armLX = -1.1 * air
      base.armRX = -1.1 * air
      base.hipY = 0.46
    }

    // ---- 动作层 ----
    const wantWeight = this.action ? 1 : 0
    this.actionWeight += (wantWeight - this.actionWeight) * Math.min(1, 12 * dt)

    let target = base
    if (this.action && this.actionWeight > 0.01) {
      const p = Math.min(1, this.action.t / this.action.dur)
      const over = actionPose(this.action.name, p)
      const blended: Pose = { ...base }
      for (const key of Object.keys(over) as (keyof Pose)[]) {
        const v = over[key]
        if (v === undefined) continue
        blended[key] = base[key] + (v - base[key]) * this.actionWeight
      }
      target = blended
    }

    // ---- 应用到关节（再插值一次，防止切换动作时跳）----
    const k = Math.min(1, 16 * dt)
    const L = (cur: number, t: number) => cur + (t - cur) * k

    this.hips.position.y = L(this.hips.position.y, target.hipY)
    this.hips.rotation.x = L(this.hips.rotation.x, target.hipPitch)
    this.hips.scale.y = 1 - this.landingSquash * 0.18
    this.hips.scale.x = 1 + this.landingSquash * 0.1
    this.hips.scale.z = 1 + this.landingSquash * 0.1

    this.torso.rotation.x = L(this.torso.rotation.x, target.torsoPitch)
    this.torso.rotation.y = L(this.torso.rotation.y, target.torsoYaw)
    this.head.rotation.x = L(this.head.rotation.x, target.headPitch)
    this.head.rotation.y = L(this.head.rotation.y, target.headYaw)

    this.armL.rotation.x = L(this.armL.rotation.x, target.armLX)
    this.armR.rotation.x = L(this.armR.rotation.x, target.armRX)
    this.armL.rotation.z = L(this.armL.rotation.z, target.armLZ)
    this.armR.rotation.z = L(this.armR.rotation.z, target.armRZ)

    this.legL.rotation.x = L(this.legL.rotation.x, target.legLX)
    this.legR.rotation.x = L(this.legR.rotation.x, target.legRX)
  }
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

function resolveCollisions(pos: THREE.Vector3, radius: number, colliders: BoxCollider[]) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i]
    const cx = Math.max(c.minX, Math.min(pos.x, c.maxX))
    const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ))
    const dx = pos.x - cx
    const dz = pos.z - cz
    const d2 = dx * dx + dz * dz
    if (d2 >= radius * radius) continue

    if (d2 > 1e-6) {
      const d = Math.sqrt(d2)
      pos.x += (dx / d) * (radius - d)
      pos.z += (dz / d) * (radius - d)
    } else {
      const dLeft = pos.x - c.minX
      const dRight = c.maxX - pos.x
      const dBack = pos.z - c.minZ
      const dFront = c.maxZ - pos.z
      const m = Math.min(dLeft, dRight, dBack, dFront)
      if (m === dLeft) pos.x = c.minX - radius
      else if (m === dRight) pos.x = c.maxX + radius
      else if (m === dBack) pos.z = c.minZ - radius
      else pos.z = c.maxZ + radius
    }
  }
}
