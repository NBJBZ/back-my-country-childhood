import * as THREE from 'three'
import { buildCourtyard } from './world/courtyard'
import { makeSkyTexture } from './world/textures'
import { Player, type InputState } from './player'
import { WatercolorRenderer } from './postfx'

const app = document.getElementById('app')!
const hud = document.getElementById('hud')!
const hint = document.getElementById('hint')!
const stats = document.getElementById('stats')!
const loading = document.getElementById('loading')!

// ---------------------------------------------------------------- 渲染器
const renderer = new THREE.WebGLRenderer({
  antialias: false, // 用 pixelRatio 超采样代替 MSAA，后处理下更划算
  powerPreference: 'high-performance',
  stencil: false,
})
let pixelScale = Math.min(window.devicePixelRatio || 1, 1.5)
renderer.setPixelRatio(pixelScale)
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.VSMShadowMap
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.NeutralToneMapping
renderer.toneMappingExposure = 1.08
renderer.info.autoReset = false
app.appendChild(renderer.domElement)

// ---------------------------------------------------------------- 场景
const scene = new THREE.Scene()
const skyTex = makeSkyTexture()
scene.background = skyTex
scene.fog = new THREE.Fog(0xe6e0cf, 24, 78)

// 环境光照（IBL）：用天空图生成一张环境贴图。
// 这一步是「真实感」的关键——砖墙、土地、瓦片都会真实地接收到天光，
// 而不是靠一盏半球光硬凑。阴影里的颜色也会偏冷，跟真的室外一样。
const pmrem = new THREE.PMREMGenerator(renderer)
pmrem.compileEquirectangularShader()
const envTarget = pmrem.fromEquirectangular(skyTex)
scene.environment = envTarget.texture
scene.environmentIntensity = 0.52
pmrem.dispose()

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 220)

// 光：下午四点的斜光。天光由 IBL 负责，这里只要一盏太阳和一盏很弱的补光。
const hemi = new THREE.HemisphereLight(0xcfe4f2, 0xb8a688, 0.22)
scene.add(hemi)

const sun = new THREE.DirectionalLight(0xffe3b4, 3.3)
sun.position.set(-17, 11, 14)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.camera.left = -16
sun.shadow.camera.right = 16
sun.shadow.camera.top = 16
sun.shadow.camera.bottom = -16
sun.shadow.camera.near = 1
sun.shadow.camera.far = 58
sun.shadow.bias = -0.0006
sun.shadow.normalBias = 0.025
sun.shadow.radius = 4
sun.shadow.blurSamples = 10
scene.add(sun)

// 一点点补光，让背光面不至于死黑
const fill = new THREE.DirectionalLight(0xc4d6e4, 0.35)
fill.position.set(13, 7, -15)
scene.add(fill)

// ---------------------------------------------------------------- 世界
const courtyard = buildCourtyard()
scene.add(courtyard.root)

const player = new Player()
player.setPosition(0, 6.2, Math.PI)
scene.add(player.root)

// ---------------------------------------------------------------- 后处理
const fx = new WatercolorRenderer(
  renderer,
  scene,
  camera,
  Math.floor(window.innerWidth * pixelScale),
  Math.floor(window.innerHeight * pixelScale),
)

// ---------------------------------------------------------------- 相机跟随
const camState = {
  yaw: 0,
  pitch: 0.24,
  dist: 5.4,
  current: new THREE.Vector3(0, 3, 12),
  target: new THREE.Vector3(),
}

function updateCamera(dt: number, snap = false) {
  const focus = player.position
  camState.target.set(focus.x, focus.y + 0.82, focus.z)

  const cp = Math.cos(camState.pitch)
  const dir = new THREE.Vector3(
    Math.sin(camState.yaw) * cp,
    Math.sin(camState.pitch),
    Math.cos(camState.yaw) * cp,
  ).normalize()

  // 相机避障：射线打到建筑就缩短距离
  let d = camState.dist
  const hit = raycastDistance(camState.target, dir, camState.dist, courtyard.colliders)
  if (hit < d) d = Math.max(1.1, hit - 0.18)

  const desired = camState.target.clone().addScaledVector(dir, d)

  // 别跑出院子（院墙没有 collider，用边界兜住）
  desired.x = THREE.MathUtils.clamp(desired.x, courtyard.bounds.minX - 0.2, courtyard.bounds.maxX + 0.2)
  desired.z = THREE.MathUtils.clamp(desired.z, courtyard.bounds.minZ - 0.2, courtyard.bounds.maxZ + 0.2)
  desired.y = Math.max(desired.y, 0.55)

  if (snap) camState.current.copy(desired)
  else camState.current.lerp(desired, Math.min(1, 9 * dt))

  camera.position.copy(camState.current)
  camera.lookAt(camState.target)
}

function raycastDistance(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  boxes: { minX: number; maxX: number; minZ: number; maxZ: number }[],
): number {
  let best = maxDist
  for (const c of boxes) {
    let t0 = 0
    let t1 = best

    if (Math.abs(dir.x) < 1e-6) {
      if (origin.x < c.minX || origin.x > c.maxX) continue
    } else {
      let ta = (c.minX - origin.x) / dir.x
      let tb = (c.maxX - origin.x) / dir.x
      if (ta > tb) [ta, tb] = [tb, ta]
      t0 = Math.max(t0, ta)
      t1 = Math.min(t1, tb)
    }

    if (Math.abs(dir.z) < 1e-6) {
      if (origin.z < c.minZ || origin.z > c.maxZ) continue
    } else {
      let ta = (c.minZ - origin.z) / dir.z
      let tb = (c.maxZ - origin.z) / dir.z
      if (ta > tb) [ta, tb] = [tb, ta]
      t0 = Math.max(t0, ta)
      t1 = Math.min(t1, tb)
    }

    if (t0 <= t1 && t0 > 0.05 && t0 < best) best = t0
  }
  return best
}

// ---------------------------------------------------------------- 输入
const keys = new Set<string>()
const input: InputState = { forward: 0, right: 0, jump: false, run: false }
let jumpLatch = false
let locked = false

window.addEventListener('keydown', (e) => {
  keys.add(e.code)
  if (e.code === 'Space') e.preventDefault()
})
window.addEventListener('keyup', (e) => {
  keys.delete(e.code)
  if (e.code === 'Space') jumpLatch = false
})
window.addEventListener('blur', () => keys.clear())

const canvas = renderer.domElement
canvas.addEventListener('click', () => {
  if (!locked) canvas.requestPointerLock()
})

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas
  hint.classList.toggle('show', !locked)
})

document.addEventListener('mousemove', (e) => {
  if (!locked) return
  camState.yaw -= e.movementX * 0.0026
  camState.pitch += e.movementY * 0.0021
  camState.pitch = THREE.MathUtils.clamp(camState.pitch, -0.16, 0.92)
})

// 没锁定也能拖拽看（方便调试）
let dragging = false
canvas.addEventListener('pointerdown', () => {
  dragging = true
})
window.addEventListener('pointerup', () => {
  dragging = false
})
window.addEventListener('pointermove', (e) => {
  if (locked || !dragging) return
  camState.yaw -= e.movementX * 0.0026
  camState.pitch = THREE.MathUtils.clamp(camState.pitch + e.movementY * 0.0021, -0.16, 0.92)
})

function readInput() {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
  const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
  input.forward = f
  input.right = r
  input.run = keys.has('ShiftLeft') || keys.has('ShiftRight')

  if (keys.has('Space') && !jumpLatch) {
    input.jump = true
    jumpLatch = true
  } else {
    input.jump = false
  }
}

// ---------------------------------------------------------------- 循环
const clock = new THREE.Clock()
let elapsed = 0
let frames = 0
let acc = 0
let fps = 60
let slowFrames = 0

function tick() {
  const raw = clock.getDelta()
  const dt = Math.min(raw, 0.05)
  elapsed += dt

  readInput()
  player.update(dt, input, camState.yaw, courtyard.colliders, courtyard.bounds)
  updateCamera(dt)
  renderer.info.reset()
  fx.render(renderer, scene, camera, elapsed)

  // 帧率与自适应降采样
  frames++
  acc += raw
  if (acc >= 0.5) {
    fps = frames / acc
    frames = 0
    acc = 0
    updateStats()

    if (fps < 48 && pixelScale > 0.8) {
      slowFrames++
      if (slowFrames >= 2) {
        pixelScale = Math.max(0.8, pixelScale - 0.15)
        applySize()
        slowFrames = 0
      }
    } else {
      slowFrames = 0
    }
  }

  requestAnimationFrame(tick)
}

function updateStats() {
  const calls = renderer.info.render.calls
  const tris = renderer.info.render.triangles
  stats.innerHTML = `${Math.round(fps)} fps · ${calls} draw call · ${(tris / 1000).toFixed(0)}k 面`
}

function applySize() {
  const w = window.innerWidth
  const h = window.innerHeight
  renderer.setPixelRatio(pixelScale)
  renderer.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  fx.setSize(Math.floor(w * pixelScale), Math.floor(h * pixelScale))
}

window.addEventListener('resize', applySize)

// ---------------------------------------------------------------- 启动
function boot() {
  applySize()
  updateCamera(0.016, true)
  // 先渲一帧，避免第一帧是黑的
  fx.render(renderer, scene, camera, 0)
  loading.classList.add('done')
  hud.classList.add('show')
  hint.classList.add('show')
  clock.start()
  requestAnimationFrame(tick)
}

requestAnimationFrame(() => setTimeout(boot, 80))

// 调试用：把关键对象挂到 window 上
;(window as unknown as Record<string, unknown>).__game = {
  scene,
  camera,
  renderer,
  player,
  fx,
  camState,
}
