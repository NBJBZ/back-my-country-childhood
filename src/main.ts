import * as THREE from 'three'
import { buildCourtyard } from './world/courtyard'
import { makeSkyTexture } from './world/textures'
import { Player, type InputState } from './player'
import { WatercolorRenderer } from './postfx'
import { sfx } from './audio'
import { timeUniform, getMaterials } from './world/materials'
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
import { GameMenu } from './game/menu'
import { Inventory, ITEMS } from './game/inventory'
import { QuestLog } from './game/quests'
import { WantedSystem } from './game/wanted'
import { PickupField } from './game/pickups'
import { Breakables } from './world/breakables'
import { Projectiles } from './game/projectile'
import { WorldMap, type MapMark } from './ui/minimap'
import { TouchControls, isTouch } from './ui/touch'
import {
  loadSave,
  writeSave,
  loadSettings,
  saveSettings,
  type SaveData,
} from './game/save'
import { calendarOf, dayEvent, seasonOfDay, SEASON_TINT, YEAR_DAYS } from './game/calendar'

const app = document.getElementById('app')!
const hud = document.getElementById('hud')!
const hint = document.getElementById('hint')!
const stats = document.getElementById('stats')!
const loading = document.getElementById('loading')!

/** 设置和存档是两回事：换新游戏不该把音量也重置 */
let settings = loadSettings()
let started = false
let settingsSaveTimer = 0

sfx.setVolume(settings.volume)
sfx.setMuted(settings.muted)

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
// 手机 GPU 扛不住高 DPR，超采样上限压低一档，掉帧时还会继续自适应往下降
let pixelScale = Math.min(window.devicePixelRatio || 1, isTouch ? 1.15 : 1.5)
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

// 音效：脚步/起跳/落地/动作全部从 Player 的事件里出来，节拍跟着动作走
player.onFootstep = (run) => sfx.step(run)
player.onJump = () => sfx.jump()
player.onLand = (s) => sfx.land(s)
player.onAction = (name) => sfx.action(name)

// 浏览器不允许自动出声，得等第一次点击或按键
const unlockAudio = () => sfx.unlock()
window.addEventListener('pointerdown', unlockAudio)
window.addEventListener('keydown', unlockAudio)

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

// ---------------------------------------------------------------- 兜里 / 任务 / 风声
const inventory = new Inventory(state)
const quests = new QuestLog(state, inventory)
const wanted = new WantedSystem({ say })

/** 躲在这些地方，没人看见的时候风声掉得快 */
const HIDE_ZONES = [
  { x: -8.8, z: 0.5, r: 2.8 }, // 院子里的柴火垛
  { x: 0, z: -4, r: 2.2 }, // 自家屋门
  { x: 96, z: 20, r: 13 }, // 麦地/玉米地
  { x: -80, z: -70, r: 20 }, // 村北杨树林
]

function isHidden(x: number, z: number): boolean {
  for (const h of HIDE_ZONES) {
    const dx = x - h.x
    const dz = z - h.z
    if (dx * dx + dz * dz < h.r * h.r) return true
  }
  return false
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
      sfx.pump()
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
    label: () =>
      quests.stage('kite') === 1
        ? '上树够风筝'
        : seasonOfDay(gameClock.day) === 'autumn'
          ? '打枣'
          : '在枣树下站一会儿',
    onInteract: () => {
      if (quests.stage('kite') === 1) {
        player.playAction('climb', 1.8)
        after(1000, () => {
          sfx.rustle()
          say(quests.notify('kite-down') ?? '风筝够下来了。', 3400)
        })
        return
      }
      const season = seasonOfDay(gameClock.day)
      if (season !== 'autumn') {
        player.playAction('point', 0.9)
        after(300, () => {
          say(
            season === 'winter'
              ? '枣树光秃秃的，枝上挂着一点雪。'
              : season === 'spring'
                ? '枣树刚发芽，叶子小得看不见。'
                : '枣还是青的，咬一口涩得咧嘴。',
          )
        })
        return
      }
      player.playAction('swing', 1.6)
      after(420, () => sfx.rustle())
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
      for (let i = 0; i < 3; i++) after(180 + i * 240, () => sfx.cluck())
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
        sfx.whine()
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
      sfx.creak()
      if (h >= 20.5 || h < 5) {
        // 睡觉：一天结束，跳到第二天早上，顺手存档
        player.playAction('lie', 1.2, true)
        after(1300, () => {
          const prevDay = gameClock.day
          const saltMsg = quests.notify('salt-home')
          const done = state.deeds.length
            ? `今天：${state.deeds.slice(0, 3).join('、')}。`
            : '今天什么也没干，就过去了。'
          gameClock.sleepTo(6, 20)
          state.stamina = 100
          state.hunger = Math.min(70, state.hunger + 18)
          state.thirst = Math.min(70, state.thirst + 18)
          state.resetDay()
          wanted.clear()
          player.stopAction()
          enterNewDay(prevDay, saltMsg ? `${saltMsg} ${done}` : done)
        })
      } else {
        player.playAction('point', 0.9)
        after(200, () => {
          const questLine = quests.notify('salt-home')
          if (questLine) say(questLine, 4000)
          else say('门轴吱呀一声。屋里暗，能看见炕沿和挂着的蚊帐。')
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
      sfx.clink()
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
      sfx.creak()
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
    position: V(-45.5, 0.5, 66),
    radius: 5.5,
    label: () => {
      const season = seasonOfDay(gameClock.day)
      return season === 'summer' ? '下水游一圈' : season === 'winter' ? '在冰上滑一会儿' : '蹲下打水漂'
    },
    onInteract: () => {
      const season = seasonOfDay(gameClock.day)
      if (season === 'summer') {
        player.playAction('wave', 1.4)
        after(400, () => {
          sfx.splash()
          state.spendStamina(12)
          state.addMood(9)
          state.drink(20)
          say('水坑边上都是泥，下去脚一滑。水是晒热的，游到中间才凉。')
          state.note('在水坑里游泳')
        })
        return
      }
      if (season === 'winter') {
        player.playAction('wave', 1.2)
        after(350, () => {
          state.spendStamina(4)
          state.addMood(8)
          say('冰面冻得结实，跑两步能滑出去老远。柳树条在岸上抽得响。')
          state.note('在冰上滑了一会儿')
        })
        return
      }
      player.playAction('squat', 0.5, true)
      after(320, () => {
        sfx.splash()
        state.addMood(5)
        say('找了半天才找到一块扁的。一下，两下，三下——沉了。')
        state.note('打了水漂')
      })
    },
  },
  {
    id: 'shop',
    position: V(13.9, 1.0, 65.4),
    radius: 2.1,
    label: () => {
      if (quests.stage('errand') === 1) return state.money >= 0.3 ? '买袋盐（3 毛）' : '盐 3 毛，钱不够'
      if (state.money < 0.5) return '看看柜台'
      return seasonOfDay(gameClock.day) === 'winter' ? '买块水果糖' : '买根冰棍'
    },
    onInteract: () => {
      if (quests.stage('errand') === 1) {
        if (state.money < 0.3) {
          say('兜里不够三毛，盐买不成。')
          return
        }
        state.addMoney(-0.3)
        inventory.add('salt')
        say(quests.notify('salt-bought') ?? '买了一袋盐。')
        return
      }
      if (state.money < 0.5) {
        say('玻璃柜里摆着冰棍，你摸了摸兜，空的。')
        return
      }
      const winter = seasonOfDay(gameClock.day) === 'winter'
      state.addMoney(-0.5)
      state.addMood(8)
      state.drink(winter ? 4 : 10)
      if (winter) {
        say('一毛钱十块水果糖，含在嘴里，甜一下午。')
        state.note('买了水果糖')
      } else {
        say('五分钱一根，奶油味。化得比吃得快。')
        state.note('买了冰棍')
      }
    },
  },
  {
    id: 'threshing-yard',
    position: V(74, 0.6, 46),
    radius: 5,
    label: () => {
      const season = seasonOfDay(gameClock.day)
      if (season === 'summer') return '帮场院上拾麦穗'
      if (season === 'autumn') return '在玉米堆上躺一会儿'
      return '绕着麦秸垛跑一圈'
    },
    onInteract: () => {
      const season = seasonOfDay(gameClock.day)
      if (season === 'summer') {
        player.playAction('squat', 0.6, true)
        after(400, () => {
          state.spendStamina(9)
          state.addMood(5)
          state.addMoney(0.2)
          const questLine = quests.notify('wheat')
          say(
            questLine
              ? `拾了一小捆麦穗，麦芒扎手。\n${questLine}`
              : '拾了一小捆麦穗，麦芒扎手。奶奶说，晒干了给你换冰棍。',
          )
          state.note('拾麦穗')
        })
        return
      }
      if (season === 'autumn') {
        player.playAction('lie', 1.2, true)
        after(450, () => {
          state.rest(16)
          state.addMood(7)
          gameClock.minutes += 20
          say('玉米堆晒得发烫，躺上去能闻见太阳味。')
          state.note('在玉米堆上躺了一会儿')
        })
        return
      }
      player.playAction('wave', 1.1)
      after(280, () => {
        state.spendStamina(8)
        state.addMood(6)
        say('麦秸垛比人还高。你绕着跑，鞋里进了麦芒，扎。')
        state.note('在场院上跑')
      })
    },
  },
  {
    id: 'field',
    position: V(96, 0.4, 20),
    radius: 5,
    label: () => {
      const season = seasonOfDay(gameClock.day)
      if (season === 'spring') return '蹲下挖荠菜'
      if (season === 'summer') return '钻进麦地'
      if (season === 'autumn') return '掰几个棒子'
      return '看看冬麦'
    },
    onInteract: () => {
      const season = seasonOfDay(gameClock.day)
      if (season === 'spring') {
        player.playAction('squat', 0.6, true)
        after(400, () => {
          state.spendStamina(5)
          state.addMood(5)
          say('荠菜贴着地皮长，得用小铲子贴着根剜。挖了半篮，回去包饺子。')
          state.note('挖了荠菜')
        })
      } else if (season === 'summer') {
        player.playAction('wave', 1.2)
        after(350, () => {
          state.addMood(7)
          say('麦子高过腰，钻进去看不见外面，只有麦芒蹭着胳膊。')
          state.note('钻了麦地')
        })
      } else if (season === 'autumn') {
        player.playAction('swing', 1.4)
        after(400, () => {
          state.spendStamina(8)
          state.addMood(5)
          say('掰棒子得先往下压，再一拧。掰了几个，手心红了。')
          state.note('掰了棒子')
        })
      } else {
        player.playAction('squat', 0.5, true)
        after(350, () => {
          state.addMood(3)
          say('冬麦贴着地，绿得发暗。冻了一冬，开春就窜起来。')
          state.note('看了冬麦')
        })
      }
    },
  },
])

// 奶奶和爷爷：等 state / interaction / gameClock 都建好之后再生出来
const npcs = createNpcs(scene, interaction, state, gameClock, {
  quests,
  wanted,
  inventory,
  say,
})

// 能砸的东西、地上能捡的东西、扔出去的石头
const breakables = new Breakables(interaction, state, gameClock, {
  report: (n) => wanted.report(n),
  say,
})
scene.add(breakables.group)

const pickups = new PickupField(interaction, inventory, state, gameClock)
scene.add(pickups.group)

const projectiles = new Projectiles({
  hitBreakable: (p) => breakables.hit(p),
  hitPerson: (p) => {
    if (npcs.nearestAdultDistance(p) < 0.85) {
      wanted.report(30)
      say('石头打着了人。', 2400)
      return true
    }
    return false
  },
})
scene.add(projectiles.group)

// 小地图 / 大地图
const map = new WorldMap()

// 手机上没 Tab 键，地图右上角那行字点一下就关
const closeMapEl = document.getElementById('bigmap-close')!
if (isTouch) closeMapEl.textContent = '点这里关闭'
closeMapEl.addEventListener('click', () => {
  if (map.isOpen) toggleMap()
})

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
  dist: settings.cameraDist,
  current: new THREE.Vector3(0, 3, 12),
  target: new THREE.Vector3(),
  firstPerson: false,
}

function updateCamera(dt: number, snap = false) {
  const focus = player.position

  // 第一视角：眼睛就在孩子的高度，身体藏起来，低头能看见自己的影子
  if (camState.firstPerson) {
    const eye = new THREE.Vector3(focus.x, focus.y + 1.16, focus.z)
    const cp = Math.cos(camState.pitch)
    const dir = new THREE.Vector3(
      -Math.sin(camState.yaw) * cp,
      -Math.sin(camState.pitch),
      -Math.cos(camState.yaw) * cp,
    ).normalize()

    camState.current.copy(eye)
    camState.target.copy(eye).add(dir)
    camera.position.copy(eye)
    camera.lookAt(camState.target)
    return
  }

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

function toggleFirstPerson() {
  if (!started || menu.isOpen) return
  camState.firstPerson = !camState.firstPerson
  player.root.visible = !camState.firstPerson
  if (camState.firstPerson) {
    camState.pitch = THREE.MathUtils.clamp(camState.pitch, -1.1, 1.1)
  } else {
    camState.pitch = THREE.MathUtils.clamp(camState.pitch, -0.16, 0.92)
    player.setFacing(camState.yaw + Math.PI)
  }
  say(camState.firstPerson ? '第一视角。低头能看见自己的鞋。' : '第三视角。', 1600)
}

function clampPitch(v: number): number {
  return camState.firstPerson
    ? THREE.MathUtils.clamp(v, -1.1, 1.1)
    : THREE.MathUtils.clamp(v, -0.16, 0.92)
}

/** 扔手里的石头：有弹弓才扔得出去，落点按镜头方向走 */
function throwStone() {
  if (!started || menu.isOpen || npcs.dialogue.isOpen || map.isOpen) return
  if (!inventory.has('slingshot')) {
    say('还不会扔。爷爷说，先帮他拾够麦穗。', 2400)
    return
  }
  if (!inventory.has('stone')) {
    say('兜里没石头了。', 1600)
    return
  }

  inventory.remove('stone')
  const p = player.position
  const cp = Math.cos(camState.pitch)
  const dir = new THREE.Vector3(
    -Math.sin(camState.yaw) * cp,
    -Math.sin(camState.pitch) + 0.16,
    -Math.cos(camState.yaw) * cp,
  ).normalize()
  const from = new THREE.Vector3(p.x, p.y + 1.02, p.z).addScaledVector(dir, 0.45)
  projectiles.throw(from, dir)
  player.playAction('swing', 0.45)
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
  renderer.toneMappingExposure = 1.08 * seasonExposure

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

// ---------------------------------------------------------------- 四季
/** 换季只改曝光和雾色，太阳本身还是按钟点走 */
let seasonExposure = 1

interface VegMaterials {
  grass: THREE.MeshStandardMaterial
  grass2: THREE.MeshStandardMaterial
  vine: THREE.MeshStandardMaterial
  straw: THREE.MeshStandardMaterial
  flower: THREE.MeshStandardMaterial
  flowerYellow: THREE.MeshStandardMaterial
}

function applySeason(day: number) {
  const tint = SEASON_TINT[seasonOfDay(day)]
  const mats = getMaterials()
  const veg = vegetation.userData.mats as VegMaterials
  const fields = ground.userData.mats as {
    wheat: THREE.MeshStandardMaterial
    corn: THREE.MeshStandardMaterial
    grove: THREE.MeshStandardMaterial
  }

  veg.grass.color.setHex(tint.grass)
  veg.grass2.color.setHex(tint.grass2)
  veg.vine.color.setHex(tint.vine)
  veg.straw.color.setHex(tint.straw)
  veg.flower.color.setHex(tint.flower)
  veg.flowerYellow.color.setHex(tint.flowerYellow)

  fields.wheat.color.setHex(tint.wheat)
  fields.corn.color.setHex(tint.corn)
  fields.grove.color.setHex(tint.grove)

  // 土有贴图，这里只做一层很淡的季相染色
  mats.dirt.color.setHex(tint.dirt)

  seasonExposure = tint.exposure
  scene.fog?.color.setHex(tint.fog)
  hemi.color.setHex(tint.hemiSky)
  hemi.groundColor.setHex(tint.hemiGround)

  // 西瓜这一类按季节露面的东西，换季时跟着改
  breakables.sync()
}

// ---------------------------------------------------------------- 菜单与存档
function applySettings() {
  sfx.setVolume(settings.volume)
  sfx.setMuted(settings.muted)
  gameClock.dayLengthSeconds = settings.dayLengthSeconds
  camState.dist = THREE.MathUtils.clamp(settings.cameraDist, 2.6, 11)
}

function scheduleSettingsSave() {
  window.clearTimeout(settingsSaveTimer)
  settingsSaveTimer = window.setTimeout(() => saveSettings(settings), 250)
}

/** 存档只记玩家自己，村子是每次现生成的 */
function saveNow(): boolean {
  if (!started) return false
  const p = player.position
  return writeSave({
    v: 1,
    savedAt: Date.now(),
    year: gameClock.year,
    day: gameClock.day,
    minutes: gameClock.minutes,
    stats: state.snapshot(),
    flags: { ...state.flags },
    deeds: [...state.deeds],
    pos: { x: p.x, z: p.z, facing: player.facingAngle },
  })
}

function applySave(data: SaveData) {
  state.restore(data.stats, data.flags, data.deeds)
  gameClock.year = Math.max(1, data.year)
  gameClock.day = Math.min(YEAR_DAYS, Math.max(1, data.day))
  gameClock.minutes = Math.max(0, Math.min(1439, data.minutes))
  player.setPosition(data.pos.x, data.pos.z, data.pos.facing)
  npcs.sync()
  breakables.sync()
  pickups.respawn()
  wanted.clear()
  camState.firstPerson = false
  player.root.visible = true
}

function resetRun() {
  state.reset()
  gameClock.reset()
  player.stopAction()
  player.setPosition(0, 6.2, Math.PI)
  npcs.sync()
  breakables.sync()
  pickups.respawn()
  wanted.clear()
  camState.firstPerson = false
  player.root.visible = true
  camState.yaw = 0
  camState.pitch = 0.24
  camState.dist = 5.9
  settings.cameraDist = 5.9
  saveSettings(settings)
}

/** 被大人追上：拎回院门口，扣点钱和时间，星星灭掉 */
let catchCooldown = 0
function caughtByAdult() {
  wanted.clear()
  catchCooldown = 3
  player.stopAction()
  player.setPosition(0, 6.2, Math.PI)
  gameClock.minutes = Math.min(1439, gameClock.minutes + 30)
  state.addMood(-14)
  state.addMoney(-Math.min(0.5, state.money))
  state.spendStamina(10)
  if (camState.firstPerson) player.root.visible = false
  say('二大爷拎着你的后领，一路把你送回院门口。\n“再让我看见，就告诉你爷爷。”', 4600)
}

/** 新的一天：换季、按日历给一句旁白、顺手存个档 */
function enterNewDay(prevDay: number, lead?: string) {
  const day = gameClock.day
  if (seasonOfDay(day) !== seasonOfDay(prevDay)) applySeason(day)

  const ev = dayEvent(day)
  if (ev?.mood) state.addMood(ev.mood)
  if (ev?.money) state.addMoney(ev.money)

  const date = calendarOf(day)
  const line = ev ? ev.text : '天亮了。'
  say(lead ? `${lead}\n${date.label}。${line}` : `${date.label}。${line}`, 6200)
  state.resetDay()
  saveNow()
}

function startRun(fromSave: boolean) {
  const data = fromSave ? loadSave() : null
  started = true
  questCache = '__init__'

  if (data) applySave(data)
  else resetRun()

  gameClock.paused = false
  applySeason(gameClock.day)
  menu.hide()
  // 点「开始/继续」本身就是用户手势，顺手铺满整屏，手机上也少了地址栏那一条
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {})

  hud.classList.add('show')
  document.getElementById('vitals')!.classList.add('show')
  document.getElementById('clock')!.classList.add('show')
  document.getElementById('money')!.classList.add('show')
  document.getElementById('minimap')!.classList.add('show')
  document.getElementById('quests')!.classList.add('show')
  document.getElementById('bag')!.classList.add('show')
  refreshHint()

  if (data) {
    say(`回来了。第 ${gameClock.year} 年，第 ${gameClock.day} 天，${calendarOf(gameClock.day).label}。`, 3200)
  } else {
    const ev = dayEvent(gameClock.day)
    if (ev?.mood) state.addMood(ev.mood)
    if (ev?.money) state.addMoney(ev.money)
    say(`第 1 年 · ${calendarOf(gameClock.day).label}。${ev?.text ?? ''}`, 6200)
    saveNow()
  }
}

function refreshHint() {
  // 触屏是拖右边转视角，没有「点画面锁定指针」这一步
  hint.classList.toggle(
    'show',
    !isTouch && started && !menu.isOpen && !modalOpen && !locked && !map.isOpen,
  )
}

/** 全屏。iOS Safari 的 iPhone 没有元素级全屏 API，这里只是静默失败 */
function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {})
  } else {
    document.documentElement.requestFullscreen?.().catch(() => {})
  }
}

function toggleMap() {
  if (!started || menu.isOpen || npcs.dialogue.isOpen) return
  map.setOpen(!map.isOpen)
  gameClock.paused = map.isOpen
  if (map.isOpen && document.pointerLockElement) document.exitPointerLock()
  refreshHint()
}

function openPause() {
  if (!started || menu.isOpen) return
  menu.showPause(
    `第 ${gameClock.year} 年 · ${calendarOf(gameClock.day).label} · ${gameClock.hhmm}`,
  )
  if (document.pointerLockElement) document.exitPointerLock()
  refreshHint()
}

function resumeGame() {
  if (!started) return
  menu.hide()
  gameClock.paused = false
  refreshHint()
}

function showTitle() {
  if (started) saveNow()
  started = false
  menu.showTitle()
  for (const id of ['minimap', 'quests', 'bag', 'money']) {
    document.getElementById(id)?.classList.remove('show')
  }
  if (document.pointerLockElement) document.exitPointerLock()
  refreshHint()
}

const menu = new GameMenu(
  {
    hasSave: () => loadSave() !== null,
    onStartNew: () => startRun(false),
    onContinue: () => startRun(true),
    onResume: () => resumeGame(),
    onSave: () => {
      menu.status(saveNow() ? '已保存' : '保存失败')
    },
    onLoad: () => startRun(true),
    onBackToTitle: () => showTitle(),
    onSettings: (next) => {
      settings = next
      applySettings()
      scheduleSettingsSave()
    },
  },
  settings,
)

// ---------------------------------------------------------------- 触屏
if (isTouch) document.body.classList.add('touch')
let touchJump = false
const touch = new TouchControls({
  onLook: (dx, dy) => {
    const sens = 0.0052 * settings.sensitivity
    camState.yaw -= dx * sens
    camState.pitch = clampPitch(camState.pitch + dy * sens * 0.81)
  },
  onJump: () => {
    touchJump = true
  },
  onInteract: () => {
    if (!started || menu.isOpen || map.isOpen) return
    interaction.interact()
  },
  onThrow: () => throwStone(),
  onToggleMap: () => toggleMap(),
  onToggleView: () => toggleFirstPerson(),
  onPause: () => openPause(),
})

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

  if (e.code === 'Escape') {
    if (!started) return
    if (map.isOpen) {
      map.setOpen(false)
      gameClock.paused = false
      refreshHint()
    } else if (menu.isOpen) {
      if (menu.current === 'settings') menu.back()
      else resumeGame()
    } else if (!modalOpen) {
      openPause()
    }
    return
  }

  if (e.code === 'KeyF' && !e.repeat) {
    toggleFullscreen()
    return
  }

  if (e.code === 'KeyV' && !e.repeat) {
    toggleFirstPerson()
    return
  }

  if (e.code === 'Tab') {
    e.preventDefault()
    toggleMap()
    return
  }

  if (!started || menu.isOpen) return
  if (e.code === 'KeyQ' && !e.repeat) throwStone()
  if (e.code === 'KeyE' && !e.repeat && !map.isOpen) interaction.interact()
  if (e.code === 'KeyM' && !e.repeat) {
    settings.muted = sfx.toggleMute()
    menu.setSettings(settings)
    scheduleSettingsSave()
    say(settings.muted ? '不出声了。' : '又有声音了。', 1200)
  }
})
window.addEventListener('keyup', (e) => {
  keys.delete(e.code)
  if (e.code === 'Space') jumpLatch = false
})
window.addEventListener('blur', () => keys.clear())

const canvas = renderer.domElement
canvas.addEventListener('click', () => {
  if (isTouch) return
  if (!started || menu.isOpen || modalOpen) return
  if (!locked) canvas.requestPointerLock()
})

document.addEventListener('pointerlockchange', () => {
  const wasLocked = locked
  locked = document.pointerLockElement === canvas
  // 玩的时候按 ESC 会先被浏览器用来退出指针锁，这一下顺手把菜单打开
  if (wasLocked && !locked && started && !menu.isOpen && !modalOpen && !map.isOpen) openPause()
  refreshHint()
})

/** 滚轮拉近拉远，距离记进设置里 */
canvas.addEventListener(
  'wheel',
  (e) => {
    if (!started || menu.isOpen) return
    e.preventDefault()
    if (camState.firstPerson) return
    const step = e.deltaY === 0 ? 0 : e.deltaY > 0 ? 0.55 : -0.55
    camState.dist = THREE.MathUtils.clamp(camState.dist + step, 2.6, 11)
    settings.cameraDist = camState.dist
    scheduleSettingsSave()
  },
  { passive: false },
)

document.addEventListener('mousemove', (e) => {
  if (!locked) return
  const sens = 0.0026 * settings.sensitivity
  camState.yaw -= e.movementX * sens
  camState.pitch = clampPitch(camState.pitch + e.movementY * sens * 0.81)
})

// 没锁定也能拖拽看（方便调试）。触屏走 touch.ts 那套，别在这里重复算一遍
let dragging = false
canvas.addEventListener('pointerdown', () => {
  if (isTouch) return
  dragging = true
})
window.addEventListener('pointerup', () => {
  dragging = false
})
window.addEventListener('pointermove', (e) => {
  if (locked || !dragging) return
  const sens = 0.0026 * settings.sensitivity
  camState.yaw -= e.movementX * sens
  camState.pitch = clampPitch(camState.pitch + e.movementY * sens * 0.81)
})

function readInput() {
  if (!started || menu.isOpen || modalOpen) {
    input.forward = 0
    input.right = 0
    input.run = false
    input.jump = false
    return
  }
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
  const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
  // 摇杆是模拟量：和键盘叠加后夹到 -1~1，推杆不满就走得慢
  input.forward = THREE.MathUtils.clamp(f + touch.move.forward, -1, 1)
  input.right = THREE.MathUtils.clamp(r + touch.move.right, -1, 1)
  input.run = keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.move.run

  if ((keys.has('Space') && !jumpLatch) || touchJump) {
    input.jump = true
    jumpLatch = true
    touchJump = false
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

  modalOpen = marblesOpen || npcs.dialogue.isOpen || menu.isOpen || map.isOpen
  const active = started && !menu.isOpen && !map.isOpen
  gameClock.paused = !active || marblesOpen

  if (active) {
    readInput()
    player.update(dt, input, camState.yaw, colliders, WORLD_BOUNDS)

    // 时间只在玩家行动时流逝——发呆的时候钟不走
    const prevDay = gameClock.day
    gameClock.advance(dt)
    if (gameClock.day !== prevDay) enterNewDay(prevDay)

    state.update(dt, gameClock.hoursThisFrame(dt))
    interaction.update(player.position)
    npcs.update(dt, player.position, wanted.chasing)
    sfx.update(dt, player.root.position.x, player.root.position.z)

    // 风声：有没有大人看见、是不是躲起来了
    const witness = npcs.nearestAdultDistance(player.position) < 15
    wanted.update(dt, witness, isHidden(player.position.x, player.position.z))

    catchCooldown = Math.max(0, catchCooldown - dt)
    if (wanted.chasing && catchCooldown === 0 && npcs.nearestChaserDistance(player.position) < 1.35) {
      caughtByAdult()
    }
  } else {
    readInput()
  }

  creatures.update(dt, elapsed)
  pickups.update(dt)
  breakables.update(dt)
  projectiles.update(dt)

  // 远处的人家藏起来
  const px = player.root.position.x
  const pz = player.root.position.z
  for (let i = 0; i < houseGroups.length; i++) {
    const h = houseGroups[i]
    const hx = (h.userData.cx as number) ?? 0
    const hz = (h.userData.cz as number) ?? 0
    h.visible = (hx - px) * (hx - px) + (hz - pz) * (hz - pz) < 160 * 160
  }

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
  date: document.getElementById('clock-date')!,
  day: document.getElementById('clock-day')!,
  phase: document.getElementById('clock-phase')!,
  money: document.getElementById('money')!,
  act: document.getElementById('act')!,
  actText: document.getElementById('act-text')!,
  bag: document.getElementById('bag')!,
  quests: document.getElementById('quests')!,
  wanted: document.getElementById('wanted')!,
  wantedStars: document.getElementById('wanted-stars')!,
  wantedLabel: document.getElementById('wanted-label')!,
}

/** 任务目标点。固定点写死，找人这类从 NPC 当前位置取 */
const QUEST_TARGETS: Record<string, { x: number; z: number }> = {
  shop: { x: 13.9, z: 65.4 },
  home: { x: 0, z: -4 },
  yard: { x: 74, z: 46 },
  jujube: { x: -7.6, z: 5 },
}

let questCache = '__init__'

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
  hudEl.date.textContent = `${calendarOf(gameClock.day).label} · ${calendarOf(gameClock.day).chapter.name}`
  hudEl.day.textContent = String(gameClock.day)
  hudEl.phase.textContent = phaseNames[gameClock.phase] ?? ''
  hudEl.money.textContent = `兜里 ${state.money.toFixed(1)} 元`

  // 兜里有什么
  const bag = inventory.list()
  hudEl.bag.classList.toggle('show', started && bag.length > 0)
  hudEl.bag.innerHTML = bag.map((i) => `<span>${ITEMS[i.id].icon} ×${i.n}</span>`).join('')

  // 风声
  hudEl.wanted.classList.toggle('show', started && wanted.level > 0)
  hudEl.wanted.classList.toggle('high', wanted.level >= 2)
  hudEl.wantedStars.textContent = wanted.stars
  hudEl.wantedLabel.textContent =
    wanted.level >= 2 ? '有人追你，找地方躲' : wanted.level === 1 ? '有人看见你了' : ''

  // 任务
  const views = quests.views()
  const sig = started ? views.map((v) => `${v.id}:${v.objective}`).join('|') : ''
  if (sig !== questCache) {
    questCache = sig
    hudEl.quests.innerHTML =
      views.length > 0
        ? views.map((v) => `<div class="q"><b>${v.title}</b><span>${v.objective}</span></div>`).join('')
        : '<div class="q-empty">找奶奶问问今天干啥</div>'
  }

  // 小地图 / 大地图
  if (started) {
    const points = npcs.points()
    const npcMarks: MapMark[] = points.map((p) => ({ x: p.x, z: p.z, kind: 'npc' }))
    const questMarks: MapMark[] = []
    for (const v of views) {
      const fixed = QUEST_TARGETS[v.target]
      const at = fixed ?? points.find((p) => p.id === v.target)
      if (at) questMarks.push({ x: at.x, z: at.z, kind: 'quest' })
    }
    map.draw(
      {
        x: player.root.position.x,
        z: player.root.position.z,
        facing: camState.firstPerson ? camState.yaw + Math.PI : player.facingAngle,
      },
      npcMarks,
      questMarks,
      wanted.level,
      views,
    )
  }

  const label = interaction.label
  if (label) {
    hudEl.actText.textContent = label
    hudEl.act.classList.add('show')
  } else {
    hudEl.act.classList.remove('show')
  }

  // 触屏：玩的时候才露摇杆，面前有东西可碰时互动键亮起来
  touch.setVisible(started && !modalOpen && !map.isOpen)
  touch.setPrompt(label !== null)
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
  applySettings()
  applySeason(gameClock.day)
  updateCamera(0.016, true)
  // 先渲一帧，避免第一帧是黑的
  updateSun()
  fx.render()
  loading.classList.add('done')
  // 先停在标题页，世界在后面慢慢转
  showTitle()
  clock.start()
  requestAnimationFrame(tick)
}

// 页面关掉/刷新前落一次盘，睡觉之外也不会白玩
window.addEventListener('beforeunload', () => {
  if (started) saveNow()
})

requestAnimationFrame(() => setTimeout(boot, 80))

// 调试用：把关键对象挂到 window 上
;(window as unknown as Record<string, unknown>).__game = {
  scene,
  camera,
  renderer,
  player,
  fx,
  camState,
  sfx,
}
