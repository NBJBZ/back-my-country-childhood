/**
 * 玩家角色：一个一年级男孩。
 *
 * 比例按真实的一年级孩子来：总高约 1.16 米，头身比 4 头身多一点，
 * 腿短、肚子圆、走路有点晃。不做夸张的卡通变形——这是「半写实骨架」的一部分。
 *
 * 动画全部程序化（不需要骨骼和动画文件）：
 * 走路时腿前后摆、手臂反向摆、身体上下起伏，站着时有轻微的呼吸。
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

    const skin = new THREE.MeshLambertMaterial({ color: 0xdfb391 })
    const shirt = new THREE.MeshLambertMaterial({ color: 0x7695ab })
    const pants = new THREE.MeshLambertMaterial({ color: 0x3f4d5e })
    const hair = new THREE.MeshLambertMaterial({ color: 0x2a2420 })
    const shoe = new THREE.MeshLambertMaterial({ color: 0x2b2723 })

    const addPart = (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      y: number,
      x = 0,
      z = 0,
    ) => {
      const m = new THREE.Mesh(geo, mat)
      m.position.set(x, y, z)
      m.castShadow = true
      m.receiveShadow = false
      parent.add(m)
      return m
    }

    // 髋部（整个身体的根）
    this.hips.position.y = 0.5
    this.root.add(this.hips)

    // 躯干
    this.torso.position.y = 0
    this.hips.add(this.torso)
    const bodyMesh = addPart(this.torso, new THREE.CapsuleGeometry(0.148, 0.13, 4, 10), shirt, 0.24)
    bodyMesh.scale.z = 0.84
    // 一点点衣摆
    const hem = addPart(this.torso, new THREE.CylinderGeometry(0.16, 0.155, 0.06, 10), shirt, 0.02)
    hem.scale.z = 0.84

    // 头（挂一个组，方便做点头/呼吸）
    this.head.position.y = 0.5
    this.torso.add(this.head)
    addPart(this.head, new THREE.SphereGeometry(0.128, 16, 12), skin, 0)

    // 头发：一个盖子
    const cap = new THREE.SphereGeometry(0.134, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62)
    addPart(this.head, cap, hair, 0.012)

    // 眼睛
    const eyeGeo = new THREE.SphereGeometry(0.018, 6, 6)
    addPart(this.head, eyeGeo, hair, 0.012, -0.048, 0.118)
    addPart(this.head, eyeGeo, hair, 0.012, 0.048, 0.118)

    // 腿（枢轴在髋部）
    this.legL.position.set(-0.082, 0, 0)
    this.legR.position.set(0.082, 0, 0)
    this.hips.add(this.legL, this.legR)
    for (const leg of [this.legL, this.legR]) {
      addPart(leg, new THREE.CapsuleGeometry(0.062, 0.25, 4, 8), pants, -0.2)
      addPart(leg, new THREE.BoxGeometry(0.1, 0.06, 0.19), shoe, -0.42, 0, 0.035)
    }

    // 手臂（枢轴在肩）
    this.armL.position.set(-0.175, 0.36, 0)
    this.armR.position.set(0.175, 0.36, 0)
    this.torso.add(this.armL, this.armR)
    for (const arm of [this.armL, this.armR]) {
      addPart(arm, new THREE.CapsuleGeometry(0.048, 0.19, 4, 8), shirt, -0.13)
      addPart(arm, new THREE.SphereGeometry(0.05, 8, 6), skin, -0.27)
    }

    this.root.rotation.y = this.facing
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
    // ---- 期望速度（相对摄像机）----
    const want = new THREE.Vector3(input.right, 0, -input.forward)
    if (want.lengthSq() > 0.0001) want.normalize()
    want.applyAxisAngle(new THREE.Vector3(0, 1, 0), cameraYaw)

    const targetSpeed = input.run ? RUN_SPEED : WALK_SPEED
    const targetVel = want.multiplyScalar(targetSpeed)

    // 平滑加速（地面摩擦感）
    const accel = this.onGround ? 12 : 4
    this.velocity.x += (targetVel.x - this.velocity.x) * Math.min(1, accel * dt)
    this.velocity.z += (targetVel.z - this.velocity.z) * Math.min(1, accel * dt)

    this.speed2D = Math.hypot(this.velocity.x, this.velocity.z)

    // ---- 跳跃与重力 ----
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

    // ---- 水平位移 + 碰撞 ----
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

    // ---- 朝向 ----
    if (this.speed2D > 0.25) {
      const target = Math.atan2(this.velocity.x, this.velocity.z)
      this.facing = lerpAngle(this.facing, target, Math.min(1, 12 * dt))
    }
    this.root.rotation.y = this.facing

    // ---- 动画 ----
    this.animate(dt, input)
  }

  private animate(dt: number, input: InputState) {
    const moving = this.speed2D > 0.2
    const runBlend = Math.min(1, Math.max(0, (this.speed2D - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)))

    if (moving) {
      this.walkPhase += dt * (7.5 + runBlend * 4.5)
    } else {
      this.walkPhase += dt * 2
    }
    this.idleTime += dt

    const amp = moving ? 0.42 + runBlend * 0.34 : 0.03
    const swing = Math.sin(this.walkPhase) * amp

    // 腿
    this.legL.rotation.x = swing
    this.legR.rotation.x = -swing

    // 手臂反摆
    this.armL.rotation.x = -swing * 0.85
    this.armR.rotation.x = swing * 0.85
    // 跑起来手臂夹紧一点
    this.armL.rotation.z = moving ? 0.12 + runBlend * 0.12 : 0.1
    this.armR.rotation.z = -(moving ? 0.12 + runBlend * 0.12 : 0.1)

    // 身体起伏
    const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * (0.022 + runBlend * 0.018) : 0
    const breathe = moving ? 0 : Math.sin(this.idleTime * 1.6) * 0.006

    // 落地压缩
    this.landingSquash *= Math.pow(0.001, dt)

    this.hips.position.y = 0.5 + bob - this.landingSquash * 0.1 + breathe
    this.hips.scale.y = 1 - this.landingSquash * 0.18
    this.hips.scale.x = 1 + this.landingSquash * 0.1
    this.hips.scale.z = 1 + this.landingSquash * 0.1

    // 躯干前倾（跑动时）
    this.torso.rotation.x = moving ? -0.06 - runBlend * 0.12 : 0

    // 头：待机时轻微环顾，跑动时稳定
    if (!moving) {
      this.head.rotation.y = Math.sin(this.idleTime * 0.45) * 0.18
      this.head.rotation.x = Math.sin(this.idleTime * 0.9) * 0.02
    } else {
      this.head.rotation.y += (0 - this.head.rotation.y) * Math.min(1, 8 * dt)
      this.head.rotation.x += (0 - this.head.rotation.x) * Math.min(1, 8 * dt)
    }

    // 空中姿态
    if (!this.onGround) {
      const air = Math.min(1, Math.abs(this.vy) / JUMP_SPEED)
      this.legL.rotation.x = -0.5 * air
      this.legR.rotation.x = 0.28 * air
      this.armL.rotation.x = -1.1 * air
      this.armR.rotation.x = -1.1 * air
      this.hips.position.y = 0.5
    }

    void input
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
