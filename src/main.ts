import * as THREE from 'three'
import { buildCourtyard } from './world/courtyard'
import { makeSkyTexture } from './world/textures'
import { Player, type InputState } from './player'
import { WatercolorRenderer } from './postfx'
import { timeUniform } from './world/materials'
import { buildVegetation } from './world/vegetation'
import { buildProps } from './world/props'
import { buildCreatures } from './world/creatures'

const app = document.getElementById('app')!
const hud = document.getElementById('hud')!
const hint = document.getElementById('hint')!
const stats = document.getElementById('stats')!
const loading = document.getElementById('loading')!

// 开发期把运行错误直接显示在画面上，headless 截图才看得到
function showError(msg: string) {
  if (!hint) return
  hint.textContent = msg.slice(0, 600)
  hint.style.cssText =
    'position:fixed;left:12px;top:12px;right:12px;transform:none;font-size:10px;line-height:1.45;padding:10px;border-radius:6px;letter-spacing:0;opacity:1;white-space:pre-wrap;font-family:monospace;z-index:99;'
  hint.classList.add('show')
}
window.addEventListener('error', (e) => showError('ERR: ' + e.message))
window.addEventListener('unhandledrejection', (e) => showError('REJ: ' + String(e.reason)))
const origConsoleError = console.error.bind(console)
console.error = (...args: unknown[]) => {
  showError('CERR: ' + args.map(String).join(' '))
  origConsoleError(...args)
}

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
scene.environmentIntensity = 0.4
pmrem.dispose()

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 220)

// 光：下午四点的斜光。天光由 IBL 负责，这里只要一盏太阳和一盏很弱的补光。
const hemi = new THREE.HemisphereLight(0xcfe4f2, 0xb8a688, 0.16)
scene.add(hemi)

const sun = new THREE.DirectionalLight(0xffe0ab, 4.3)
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
const fill = new THREE.DirectionalLight(0xc4d6e4, 0.16)
fill.position.set(13, 7, -15)
scene.add(fill)

// ---------------------------------------------------------------- 太阳
const sunDir = sun.position.clone().normalize()

function makeSunGlowTexture(): THREE.CanvasTexture {
  const S = 256
  const c = document.createElement('canvas')
  c.width = S
  c.height = S
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0.0, 'rgba(255, 252, 240, 1)')
  g.addColorStop(0.09, 'rgba(255, 244, 208, 0.96)')
  g.addColorStop(0.22, 'rgba(255, 226, 170, 0.42)')
  g.addColorStop(0.48, 'rgba(255, 206, 148, 0.12)')
  g.addColorStop(1.0, 'rgba(255, 196, 140, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

const sunSprite = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: makeSunGlowTexture(),
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  }),
)
sunSprite.scale.set(52, 52, 1)
scene.add(sunSprite)

// ---------------------------------------------------------------- 世界
const courtyard = buildCourtyard()
scene.add(courtyard.root)

// 院子里的生活：道具、植被、动物
const props = buildProps()
scene.add(props.group)

const vegetation = buildVegetation()
scene.add(vegetation)

const creatures = buildCreatures()
scene.add(creatures.group)

// 玩家要同时被院子和道具挡住
const colliders = courtyard.colliders.concat(props.colliders)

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

/** 太阳的屏幕位置，喂给体积光 */
const sunScreenPoint = new THREE.Vector3()
function updateSun() {
  sunSprite.position.copy(camera.position).addScaledVector(sunDir, 130)
  camera.updateMatrixWorld()
  sunScreenPoint
    .copy(camera.position)
    .addScaledVector(sunDir, 120)
    .project(camera)
  const inFront = sunScreenPoint.z > -1 && sunScreenPoint.z < 1
  fx.setSun(sunScreenPoint.x * 0.5 + 0.5, sunScreenPoint.y * 0.5 + 0.5, inFront)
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

  timeUniform.value = elapsed
  readInput()
  player.update(dt, input, camState.yaw, colliders, courtyard.bounds)
  creatures.update(dt, elapsed)
  updateCamera(dt)
  updateSun()
  renderer.info.reset()
  fx.render()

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
  updateSun()
  fx.render()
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
