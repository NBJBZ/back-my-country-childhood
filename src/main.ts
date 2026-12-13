import * as THREE from 'three'
import { buildCourtyard } from './world/courtyard'
import { makeSkyTexture } from './world/textures'
import { Player, type InputState } from './player'
import { WatercolorRenderer } from './postfx'
import { timeUniform } from './world/materials'
import { buildVegetation } from './world/vegetation'
import { buildProps } from './world/props'
import { buildCreatures } from './world/creatures'
import { GameState } from './game/state'
import { GameClock, computeSun } from './game/time'
import { InteractionSystem } from './game/interaction'
import { playMarbles } from './game/minigames/marbles'
import { createNpcs } from './game/npc'
import { buildGround } from './world/ground'
import { buildSchool } from './world/school'
import { buildVillage } from './world/village'
import { buildLandmarks } from './world/landmarks'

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
scene.fog = new THREE.Fog(0xe6e0cf, 45, 210)

// 环境光照（IBL）：用天空图生成一张环境贴图。
// 这一步是「真实感」的关键——砖墙、土地、瓦片都会真实地接收到天光，
// 而不是靠一盏半球光硬凑。阴影里的颜色也会偏冷，跟真的室外一样。
const pmrem = new THREE.PMREMGenerator(renderer)
pmrem.compileEquirectangularShader()
const envTarget = pmrem.fromEquirectangular(skyTex)
scene.environment = envTarget.texture
scene.environmentIntensity = 0.4
pmrem.dispose()

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 420)

// 光：下午四点的斜光。天光由 IBL 负责，这里只要一盏太阳和一盏很弱的补光。
const hemi = new THREE.HemisphereLight(0xcfe4f2, 0xb8a688, 0.16)
scene.add(hemi)

const sun = new THREE.DirectionalLight(0xffe0ab, 4.3)
sun.position.set(-17, 11, 14)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.camera.left = -38
sun.shadow.camera.right = 38
sun.shadow.camera.top = 38
sun.shadow.camera.bottom = -38
sun.shadow.camera.near = 1
sun.shadow.camera.far = 96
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
const sunDir = new THREE.Vector3().copy(sun.position).normalize()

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

// 村子：地面、学校（民居和地标随后接入）
const ground = buildGround()
scene.add(ground)

const school = buildSchool()
scene.add(school.group)

const village = buildVillage()
scene.add(village.group)

const landmarks = buildLandmarks()
scene.add(landmarks.group)

// 远处的人家按距离隐藏，省 draw call
const houseGroups: THREE.Object3D[] = []
village.group.traverse((o) => {
  if (o.name.startsWith('house-')) houseGroups.push(o)
})

// 玩家要同时被院子和道具挡住
const colliders = courtyard.colliders.concat(
  props.colliders,
  school.colliders,
  village.colliders,
  landmarks.colliders,
)

/** 整个村子的活动范围 */
const WORLD_BOUNDS = { minX: -175, maxX: 175, minZ: -155, maxZ: 145 }

const player = new Player()
player.setPosition(0, 6.2, Math.PI)
scene.add(player.root)

// ---------------------------------------------------------------- 游戏状态
const state = new GameState()
const gameClock = new GameClock()
const interaction = new InteractionSystem()
/** 弹珠、对话这类模态界面打开时，屏蔽移动输入 */
let modalOpen = false
let marblesOpen = false

const toastEl = document.getElementById('toast')!
let toastTimer = 0
/** 屏幕中央的一句旁白。这个游戏的叙事主要靠它，不靠弹窗。 */
function say(text: string, ms = 2800) {
  toastEl.textContent = text
  toastEl.classList.add('show')
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms)
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** 动作做到位之后再结算，不然水还没到嘴边就解渴了 */
function after(ms: number, fn: () => void) {
  window.setTimeout(fn, ms)
}

// ---------------------------------------------------------------- 可交互的东西
// 位置对应院子里的实物。半径给得宽松一点，走过去就能碰到。
interaction.addAll([
  {
    id: 'vat',
    position: V(4.4, 0.6, 5.4),
    radius: 1.5,
    label: () => (state.thirst > 12 ? '喝一瓢水' : '看看水缸'),
    onInteract: () => {
      if (state.thirst > 12) {
        player.playAction('drink', 1.9)
        after(950, () => {
          state.drink(52)
          state.addMood(1)
          say('井水凉，喝下去打了个激灵。')
          state.note('喝了水')
        })
      } else {
        player.playAction('squat', 0.5, true)
        say('水缸里的水照见你的脸，晃来晃去。')
      }
    },
  },
  {
    id: 'well',
    position: V(6.2, 0.6, 7.6),
    radius: 1.6,
    label: () => (state.stamina > 20 ? '压一桶水' : '没劲了'),
    onInteract: () => {
      player.playAction('swing', 1.7)
      after(700, () => {
        state.spendStamina(9)
        state.drink(40)
        say('压了半天才出水，先出来的那点浑，后面才清。')
        state.note('压了一桶水')
      })
    },
  },
  {
    id: 'jujube',
    position: V(-7.6, 1.2, 5),
    radius: 1.9,
    label: () => '打枣',
    onInteract: () => {
      player.playAction('swing', 1.6)
      after(650, () => {
        const lucky = Math.random() < 0.55
        if (lucky) {
          state.addMood(5)
          state.addMoney(0.2)
          say('一竿子下去落了一地，捡了满满一兜。挑最红的那个吃了，甜。')
          state.note('打了枣')
        } else {
          state.addMood(1)
          say('敲了半天，只掉下来几个青的，涩。')
        }
      })
    },
  },
  {
    id: 'hens',
    position: V(8.9, 0.6, 8.2),
    radius: 1.7,
    label: () => '喂鸡',
    onInteract: () => {
      player.playAction('swing', 1.2)
      after(520, () => {
        state.addMood(4)
        state.spendStamina(3)
        say('撒了一把谷子，鸡扑棱着翅膀抢，那只黑的总是抢得最凶。')
        state.note('喂了鸡')
      })
    },
  },
  {
    id: 'stone-table',
    position: V(-3.4, 0.8, 2.2),
    radius: 1.7,
    label: () => '坐下歇会儿',
    onInteract: () => {
      player.playAction('sit', 0.7, true)
      after(450, () => {
        state.rest(22)
        gameClock.minutes += 25
        say('石桌被晒得温热。坐着不动，听见墙外有人推着车过去。')
        state.note('在石桌坐了一会儿')
      })
    },
  },
  {
    id: 'threshold',
    position: V(0, 0.4, -3.4),
    radius: 1.4,
    label: () => '坐在门槛上',
    onInteract: () => {
      player.playAction('sit', 0.7, true)
      after(450, () => {
        state.rest(12)
        state.addMood(3)
        gameClock.minutes += 18
        say('坐在门槛上，正好能看见整个院子。奶奶说你小时候就在这儿等她回来。')
        state.note('坐了门槛')
      })
    },
  },
  {
    id: 'haystack',
    position: V(-8.8, 1.2, 0.5),
    radius: 1.8,
    label: () => '爬上去',
    onInteract: () => {
      player.playAction('climb', 1.7)
      after(1000, () => {
        player.playAction('lie', 1.0, true)
        state.spendStamina(12)
        state.addMood(7)
        gameClock.minutes += 20
        say('柴火垛有点扎，但躺上去软。天上的云走得特别快，你数到第十七朵就睡着了。')
        state.note('爬了柴火垛')
      })
    },
  },
  {
    id: 'jars',
    position: V(-3.2, 0.5, -3.5),
    radius: 1.5,
    label: () => '掀开坛子看看',
    onInteract: () => {
      player.playAction('squat', 0.55, true)
      after(320, () => {
        say('腌的萝卜，一股酸味冲上来。盖子得盖严，不然奶奶要说。')
        state.addMood(1)
      })
    },
  },
  {
    id: 'dog',
    position: V(-8.5, 0.4, 6.9),
    radius: 1.8,
    label: () => '摸摸它',
    onInteract: () => {
      player.playAction('squat', 0.55, true)
      after(320, () => {
        state.addMood(6)
        say('它抬头看了你一眼，尾巴在地上扫了两下，又趴回去了。')
        state.note('摸了摸狗')
      })
    },
  },
  {
    id: 'front-door',
    position: V(0, 1.0, -3.9),
    radius: 1.6,
    label: () => {
      const h = gameClock.hourFloat
      return h >= 20.5 || h < 5 ? '回屋睡觉' : '推门进屋'
    },
    onInteract: () => {
      const h = gameClock.hourFloat
      if (h >= 20.5 || h < 5) {
        // 睡觉：一天结束，跳到第二天早上
        player.playAction('lie', 1.2, true)
        after(1300, () => {
          const done = state.deeds.length
            ? `今天：${state.deeds.slice(0, 3).join('、')}。`
            : '今天什么也没干，就过去了。'
          gameClock.sleepTo(6, 20)
          state.stamina = 100
          state.hunger = Math.min(70, state.hunger + 18)
          state.thirst = Math.min(70, state.thirst + 18)
          state.resetDay()
          player.stopAction()
          say(`第 ${gameClock.day} 天。${done}`)
        })
      } else {
        player.playAction('point', 0.9)
        after(200, () => {
          say('门轴吱呀一声。屋里暗，能看见炕沿和挂着的蚊帐。')
          state.note('进了屋')
        })
      }
    },
  },
  {
    id: 'marbles',
    position: V(1.6, 0.15, 7.6),
    radius: 1.7,
    label: () => (modalOpen ? null : '蹲下打弹珠'),
    onInteract: () => {
      if (marblesOpen) return
      marblesOpen = true
      gameClock.paused = true
      player.playAction('squat', 0.5, true)
      say('这是你的玻璃球，那颗猫眼的是最宝贝的。')
      playMarbles(1).then((r) => {
        marblesOpen = false
        gameClock.paused = false
        player.stopAction()
        if (r.win) {
          state.addMood(6)
          state.addMoney(0.1)
          say(`赢了 ${r.score} 颗。揣兜里，回头藏床底下。`)
          state.note('赢了弹珠')
        } else {
          state.addMood(-2)
          say('输了。下次得瞄得准一点。')
        }
      })
    },
  },

  // ---- 村子 ----
  {
    id: 'school-gate',
    position: V(72, 1.2, -4.2),
    radius: 2.4,
    label: () => '进学校',
    onInteract: () => {
      player.playAction('point', 0.8)
      after(220, () => {
        say('铁门吱呀一声。操场空着，旗杆上的绳子在风里敲。')
        state.note('去了学校')
      })
    },
  },
  {
    id: 'big-tree',
    position: V(4, 1.6, 96),
    radius: 2.8,
    label: () => '在树下坐会儿',
    onInteract: () => {
      player.playAction('sit', 0.7, true)
      after(420, () => {
        state.rest(16)
        state.addMood(4)
        gameClock.minutes += 22
        say('树荫底下凉。石碾子被磨得发亮，不知道多少年了。')
        state.note('在大槐树下坐了')
      })
    },
  },
  {
    id: 'pond',
    position: V(-62, 0.5, 66),
    radius: 4.5,
    label: () => '蹲下打水漂',
    onInteract: () => {
      player.playAction('squat', 0.5, true)
      after(320, () => {
        state.addMood(5)
        say('找了半天才找到一块扁的。一下，两下，三下——沉了。')
        state.note('打了水漂')
      })
    },
  },
  {
    id: 'shop',
    position: V(17.5, 1.0, 64),
    radius: 2.2,
    label: () => (state.money >= 0.5 ? '买根冰棍' : '看看柜台'),
    onInteract: () => {
      if (state.money >= 0.5) {
        state.addMoney(-0.5)
        state.addMood(8)
        state.drink(10)
        say('五分钱一根，奶油味。化得比吃得快。')
        state.note('买了冰棍')
      } else {
        say('玻璃柜里摆着冰棍，你摸了摸兜，空的。')
      }
    },
  },
  {
    id: 'threshing-yard',
    position: V(74, 0.6, 46),
    radius: 5,
    label: () => '绕着麦秸垛跑一圈',
    onInteract: () => {
      player.playAction('wave', 1.1)
      after(280, () => {
        state.spendStamina(8)
        state.addMood(6)
        say('麦秸垛比人还高。你绕着跑，鞋里进了麦芒，扎。')
        state.note('在场院上跑')
      })
    },
  },
])

// 奶奶和爷爷：等 state / interaction / gameClock 都建好之后再生出来
const npcs = createNpcs(scene, interaction, state, gameClock)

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
  dist: 5.9,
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
  desired.x = THREE.MathUtils.clamp(desired.x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX)
  desired.z = THREE.MathUtils.clamp(desired.z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ)
  desired.y = Math.max(desired.y, 0.55)

  if (snap) camState.current.copy(desired)
  else camState.current.lerp(desired, Math.min(1, 9 * dt))

  camera.position.copy(camState.current)
  camera.lookAt(camState.target)
}

/** 太阳的屏幕位置，喂给体积光 */
const sunScreenPoint = new THREE.Vector3()
function updateSun() {
  // 一天里太阳会自己走：清晨在东边低处发橙，晌午在头顶发白，傍晚西沉
  const s = computeSun(gameClock.hourFloat)
  sunDir.set(s.dir[0], s.dir[1], s.dir[2]).normalize()

  sun.position.copy(sunDir).multiplyScalar(34)
  sun.color.setRGB(s.color[0], s.color[1], s.color[2])
  sun.intensity = s.intensity

  scene.environmentIntensity = 0.16 + s.ambient * 0.85
  hemi.intensity = 0.1 + s.daylight * 0.14
  fill.intensity = 0.07 + s.daylight * 0.12

  sunSprite.position.copy(camera.position).addScaledVector(sunDir, 130)
  sunSprite.material.opacity = s.daylight > 0.03 ? 0.9 : 0.22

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
  if (e.code === 'KeyE' && !e.repeat) interaction.interact()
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
  if (modalOpen) {
    input.forward = 0
    input.right = 0
    input.run = false
    input.jump = false
    return
  }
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
  player.update(dt, input, camState.yaw, colliders, WORLD_BOUNDS)
  creatures.update(dt, elapsed)
  npcs.update(dt, player.position)

  // 远处的人家藏起来
  const px = player.root.position.x
  const pz = player.root.position.z
  for (let i = 0; i < houseGroups.length; i++) {
    const h = houseGroups[i]
    const hx = (h.userData.cx as number) ?? 0
    const hz = (h.userData.cz as number) ?? 0
    h.visible = (hx - px) * (hx - px) + (hz - pz) * (hz - pz) < 160 * 160
  }
  modalOpen = marblesOpen || npcs.dialogue.isOpen

  // 时间只在玩家行动时流逝——发呆的时候钟不走
  gameClock.advance(dt)
  state.update(dt, gameClock.hoursThisFrame(dt))
  interaction.update(player.position)

  updateCamera(dt)
  updateSun()
  updateHud(dt)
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

const hudEl = {
  stamina: document.getElementById('v-stamina')!,
  hunger: document.getElementById('v-hunger')!,
  thirst: document.getElementById('v-thirst')!,
  mood: document.getElementById('v-mood')!,
  time: document.getElementById('clock-time')!,
  day: document.getElementById('clock-day')!,
  phase: document.getElementById('clock-phase')!,
  act: document.getElementById('act')!,
  actText: document.getElementById('act-text')!,
}

const phaseNames: Record<string, string> = {
  dawn: '清晨',
  morning: '上午',
  noon: '晌午',
  afternoon: '下午',
  dusk: '傍晚',
  night: '夜里',
}

let hudAcc = 0
function updateHud(dt: number) {
  hudAcc += dt
  if (hudAcc < 0.12) return
  hudAcc = 0

  // 四条都做成「越满越好」：肚子和渴显示的是剩余量
  hudEl.stamina.style.width = `${state.stamina}%`
  hudEl.hunger.style.width = `${100 - state.hunger}%`
  hudEl.thirst.style.width = `${100 - state.thirst}%`
  hudEl.mood.style.width = `${state.mood}%`

  hudEl.time.textContent = gameClock.hhmm
  hudEl.day.textContent = String(gameClock.day)
  hudEl.phase.textContent = phaseNames[gameClock.phase] ?? ''

  const label = interaction.label
  if (label) {
    hudEl.actText.textContent = label
    hudEl.act.classList.add('show')
  } else {
    hudEl.act.classList.remove('show')
  }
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
  try {
    bootInner()
  } catch (e) {
    const sub = loading.querySelector('.s')
    if (sub) sub.textContent = 'ERR: ' + (e instanceof Error ? e.message : String(e))
    console.error(e)
  }
}

function bootInner() {
  applySize()
  updateCamera(0.016, true)
  // 先渲一帧，避免第一帧是黑的
  updateSun()
  fx.render()
  loading.classList.add('done')
  hud.classList.add('show')
  hint.classList.add('show')
  document.getElementById('vitals')!.classList.add('show')
  document.getElementById('clock')!.classList.add('show')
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
