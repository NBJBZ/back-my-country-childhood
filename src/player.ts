/**
 * 玩家角色：一个一年级男孩。
 *
 * 比例按真实的一年级孩子来：总高 1.16 米，头身比 4.8，腿短、肚子圆。
 *
 * 身体用 LatheGeometry 车出轮廓（不是胶囊），所以有胯、有腰、有胸、
 * 有肩，前后还压扁了一点。四肢分成上臂/前臂/手、大腿/小腿/脚，
 * 所以有肘和膝的转折，不是一根管子。
 *
 * 动画仍然是纯程序化的（走、跑、跳、落地压缩、待机呼吸和环顾），
 * 不依赖任何骨骼文件。
 */
import * as THREE from 'three'
import type { BoxCollider } from './world/courtyard'

export interface InputState {
  forward: number
  right: number
  jump: boolean
  run: boolean
}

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

    // ---------- 髋部（整个身体的根）----------
    this.hips.position.y = 0.46
    this.root.add(this.hips)

    // ---------- 躯干 ----------
    this.torso.position.y = 0
    this.hips.add(this.torso)

    const profile = TORSO_PROFILE.map(([r, h]) => new THREE.Vector2(r, h))
    const torsoGeo = new THREE.LatheGeometry(profile, 16)
    // 人不是回转体：前后压扁一点，才像人的胸腔
    torsoGeo.scale(1, 1, 0.74)
    torsoGeo.computeVertexNormals()
    add(this.torso, torsoGeo, shirt)

    // 衣摆
    const hemGeo = new THREE.CylinderGeometry(0.163, 0.166, 0.05, 16)
    hemGeo.scale(1, 1, 0.76)
    add(this.torso, hemGeo, shirt, 0, 0.015, 0)

    // 领口
    const collarGeo = new THREE.CylinderGeometry(0.072, 0.086, 0.035, 14)
    collarGeo.scale(1, 1, 0.8)
    add(this.torso, collarGeo, collar, 0, 0.487, 0)

    // 脖子
    add(this.torso, new THREE.CylinderGeometry(0.052, 0.058, 0.06, 12), skin, 0, 0.53, 0)

    // ---------- 头 ----------
    this.head.position.y = 0.595
    this.torso.add(this.head)

    const headGeo = new THREE.SphereGeometry(0.106, 20, 16)
    headGeo.scale(1, 1.06, 1.0)
    add(this.head, headGeo, skin)

    // 头发：一个略大的盖子，只盖到额头
    const hairGeo = new THREE.SphereGeometry(0.112, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58)
    hairGeo.scale(1, 1.06, 1.0)
    add(this.head, hairGeo, hair, 0, 0.008, 0)

    // 后脑勺补一块
    const backHair = new THREE.SphereGeometry(0.109, 18, 12, Math.PI, Math.PI, Math.PI * 0.18, Math.PI * 0.6)
    backHair.scale(1, 1.05, 1.0)
    add(this.head, backHair, hair, 0, 0.004, 0)

    // 耳朵
    for (const ex of [-0.103, 0.103]) {
      const earGeo = new THREE.SphereGeometry(0.026, 8, 8)
      earGeo.scale(0.5, 1.0, 0.75)
      add(this.head, earGeo, skin, ex, -0.008, 0)
    }

    // 鼻子
    const noseGeo = new THREE.SphereGeometry(0.019, 8, 8)
    noseGeo.scale(0.85, 1.0, 1.1)
    add(this.head, noseGeo, skin, 0, -0.013, 0.103)

    // 眼睛
    for (const ex of [-0.041, 0.041]) {
      add(this.head, new THREE.SphereGeometry(0.016, 8, 8), hair, ex, 0.011, 0.097)
    }

    // ---------- 腿 ----------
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

    // ---------- 手臂 ----------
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

  setPosition(x: number, z: number, facing = Math.PI) {
    this.root.position.set(x, 0, z)
    this.y = 0
    this.vy = 0
    this.facing = facing
    this.root.rotation.y = facing
  }

  update(
    dt: number,
    input: InputState,
    cameraYaw: number,
    colliders: BoxCollider[],
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  ) {
    const want = new THREE.Vector3(input.right, 0, -input.forward)
    if (want.lengthSq() > 0.0001) want.normalize()
    want.applyAxisAngle(new THREE.Vector3(0, 1, 0), cameraYaw)

    const targetSpeed = input.run ? RUN_SPEED : WALK_SPEED
    const targetVel = want.multiplyScalar(targetSpeed)

    const accel = this.onGround ? 12 : 4
    this.velocity.x += (targetVel.x - this.velocity.x) * Math.min(1, accel * dt)
    this.velocity.z += (targetVel.z - this.velocity.z) * Math.min(1, accel * dt)

    this.speed2D = Math.hypot(this.velocity.x, this.velocity.z)

    if (input.jump && this.onGround) {
      this.vy = JUMP_SPEED
      this.onGround = false
    }
    this.vy -= GRAVITY * dt
    this.y += this.vy * dt
    if (this.y <= 0) {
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

    const amp = moving ? 0.42 + runBlend * 0.34 : 0.03
    const swing = Math.sin(this.walkPhase) * amp

    this.legL.rotation.x = swing
    this.legR.rotation.x = -swing

    this.armL.rotation.x = -swing * 0.85
    this.armR.rotation.x = swing * 0.85
    this.armL.rotation.z = moving ? 0.1 + runBlend * 0.1 : 0.07
    this.armR.rotation.z = -(moving ? 0.1 + runBlend * 0.1 : 0.07)

    const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * (0.022 + runBlend * 0.018) : 0
    const breathe = moving ? 0 : Math.sin(this.idleTime * 1.6) * 0.006

    this.landingSquash *= Math.pow(0.001, dt)

    this.hips.position.y = 0.46 + bob - this.landingSquash * 0.1 + breathe
    this.hips.scale.y = 1 - this.landingSquash * 0.18
    this.hips.scale.x = 1 + this.landingSquash * 0.1
    this.hips.scale.z = 1 + this.landingSquash * 0.1

    this.torso.rotation.x = moving ? -0.06 - runBlend * 0.12 : 0

    if (!moving) {
      this.head.rotation.y = Math.sin(this.idleTime * 0.45) * 0.18
      this.head.rotation.x = Math.sin(this.idleTime * 0.9) * 0.02
    } else {
      this.head.rotation.y += (0 - this.head.rotation.y) * Math.min(1, 8 * dt)
      this.head.rotation.x += (0 - this.head.rotation.x) * Math.min(1, 8 * dt)
    }

    if (!this.onGround) {
      const air = Math.min(1, Math.abs(this.vy) / JUMP_SPEED)
      this.legL.rotation.x = -0.5 * air
      this.legR.rotation.x = 0.28 * air
      this.armL.rotation.x = -1.1 * air
      this.armR.rotation.x = -1.1 * air
      this.hips.position.y = 0.46
    }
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
