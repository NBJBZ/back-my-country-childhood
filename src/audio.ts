/**
 * 全程序化音效：没有音频文件，全部由 Web Audio 现算。
 *
 * 为什么不用 mp3/wav：一是 dist 现在是单文件（file:// 双击能跑），一旦引入音频文件
 * 又得回到 fetch，file:// 下会被 CORS 拦住；二是几十个音效素材比几行合成代码重得多。
 *
 * 结构：一份噪声 buffer + 振荡器 → 滤波器 → 包络 → 主增益 → 压缩器。
 * 脚步、水、风都是噪声过不同滤波器；鸡叫狗叫是振荡器做频率包络。
 */

let ac: AudioContext | null = null
let master: GainNode | null = null
let noiseBuf: AudioBuffer | null = null
let muted = false
/** 主音量 0~1，设置页直接改这个 */
let volume = 0.5
/** 临时音量系数：远处活物出声时压小 */
let volScale = 1

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/** 距离下一次「院子里有动静」的倒计时 */
let chatter = 6

/** 静音时主增益直接归零，音量滑块只记数值 */
function masterGain(): number {
  return muted ? 0 : volume
}

function applyMasterGain(immediate = false) {
  if (!ac || !master) return
  const target = masterGain()
  if (immediate) master.gain.value = target
  else master.gain.setTargetAtTime(target, ac.currentTime, 0.05)
}

function ensure(): AudioContext | null {
  if (ac) return ac
  if (typeof window.AudioContext === 'undefined') return null
  ac = new AudioContext()
  master = ac.createGain()
  master.gain.value = masterGain()
  const comp = ac.createDynamicsCompressor()
  comp.threshold.value = -16
  comp.ratio.value = 4
  master.connect(comp)
  comp.connect(ac.destination)

  // 2 秒白噪声，所有脚步、水声、风声都从这一份 buffer 里裁
  const len = Math.floor(ac.sampleRate * 2)
  noiseBuf = ac.createBuffer(1, len, ac.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  return ac
}

interface NoiseOpts {
  dur: number
  gain: number
  type?: BiquadFilterType
  freq?: number
  freqTo?: number
  q?: number
  attack?: number
  delay?: number
}

function noise(o: NoiseOpts) {
  const c = ac
  if (!c || !master || !noiseBuf) return
  const t0 = c.currentTime + (o.delay ?? 0)
  const { dur, freq = 1000, freqTo, q = 1, type = 'bandpass', attack = 0.004 } = o

  const src = c.createBufferSource()
  src.buffer = noiseBuf
  src.loop = true

  const f = c.createBiquadFilter()
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(freq, t0)
  if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t0 + dur)

  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(o.gain * volScale, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

  src.connect(f)
  f.connect(g)
  g.connect(master)
  src.start(t0, Math.random() * 1.5)
  src.stop(t0 + dur + 0.03)
}

interface ToneOpts {
  freq: number
  to?: number
  dur: number
  gain: number
  type?: OscillatorType
  delay?: number
  attack?: number
  /** 低通截止：把方波/锯齿磨圆，听着不像电子琴 */
  cut?: number
  /** 颤音速率，猫叫鸟叫靠它 */
  vib?: number
}

function tone(o: ToneOpts) {
  const c = ac
  if (!c || !master) return
  const t0 = c.currentTime + (o.delay ?? 0)
  const { dur, freq, to, type = 'sine', attack = 0.008, cut, vib } = o

  const osc = c.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur)

  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(o.gain * volScale, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.02)

  let head: AudioNode = osc
  if (cut) {
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.Q.value = 1
    f.frequency.setValueAtTime(cut, t0)
    osc.connect(f)
    head = f
  }
  head.connect(g)
  g.connect(master)

  if (vib) {
    const lfo = c.createOscillator()
    lfo.frequency.value = vib
    const depth = c.createGain()
    depth.gain.value = freq * 0.07
    lfo.connect(depth)
    depth.connect(osc.frequency)
    lfo.start(t0)
    lfo.stop(t0 + dur + 0.05)
  }

  osc.start(t0)
  osc.stop(t0 + dur + 0.05)
}

/** 按距离压一下音量再出声 */
function withVol(v: number, fn: () => void) {
  const prev = volScale
  volScale = v
  fn()
  volScale = prev
}

export const sfx = {
  /** 调试用：none = 还没建、suspended = 等用户手势、running = 正常 */
  get state() {
    return ac ? ac.state : 'none'
  },

  /** 必须在用户手势里调一次：浏览器不允许页面自动出声 */
  unlock() {
    const c = ensure()
    if (c && c.state === 'suspended') void c.resume()
  },

  toggleMute() {
    muted = !muted
    applyMasterGain()
    return muted
  },

  setMuted(on: boolean) {
    muted = on
    applyMasterGain()
  },

  get isMuted() {
    return muted
  },

  /** 0~1。设置页拖动时实时生效，不用等关掉菜单 */
  setVolume(v: number) {
    volume = Math.max(0, Math.min(1, v))
    if (!muted) applyMasterGain()
  },

  get volume() {
    return volume
  },

  /** 脚步：run 0=走 1=跑。走路闷，跑步亮且重 */
  step(run: number) {
    noise({
      dur: 0.085 - run * 0.02,
      gain: 0.15 + run * 0.13,
      freq: rnd(800, 1300) + run * 600,
      q: 0.9,
    })
    tone({ freq: rnd(74, 92), to: 44, dur: 0.1, gain: 0.09 + run * 0.07, type: 'sine' })
  },

  jump() {
    noise({ dur: 0.2, gain: 0.1, freq: 380, freqTo: 1500, q: 0.8, attack: 0.02 })
  },

  land(strength: number) {
    tone({ freq: 72, to: 38, dur: 0.16, gain: 0.06 + strength * 0.14, type: 'sine' })
    noise({ dur: 0.13, gain: 0.07 + strength * 0.1, freq: rnd(650, 1000), q: 1 })
  },

  /** 动作音效，按玩家动作名分发 */
  action(name: string) {
    switch (name) {
      // 喝水：三口，气泡感的低频嘟噜
      case 'drink':
        for (let i = 0; i < 3; i++) {
          tone({ freq: rnd(190, 260), to: 85, dur: 0.12, gain: 0.1, delay: i * 0.34, cut: 700 })
          noise({ dur: 0.1, gain: 0.05, freq: rnd(500, 900), q: 1.5, delay: i * 0.34 })
        }
        break
      // 挥竿：一道呼啸 + 树梢回响
      case 'swing':
        noise({ dur: 0.26, gain: 0.13, freq: 600, freqTo: 2600, q: 1.2, attack: 0.03 })
        noise({ dur: 0.4, gain: 0.05, freq: 3200, freqTo: 900, q: 0.7, delay: 0.3 })
        break
      // 爬：麦秸/柴火垛的碎响
      case 'climb':
        for (let i = 0; i < 5; i++) {
          noise({ dur: 0.14, gain: 0.06, type: 'highpass', freq: rnd(1800, 3400), delay: i * 0.13 })
        }
        break
      // 坐/蹲：衣服的摩擦
      case 'sit':
      case 'squat':
        noise({ dur: 0.3, gain: 0.06, type: 'lowpass', freq: 900, q: 0.6, attack: 0.03 })
        break
      // 躺：衣料 + 身子落下去那一下
      case 'lie':
        noise({ dur: 0.42, gain: 0.07, type: 'lowpass', freq: 720, attack: 0.05 })
        tone({ freq: 62, to: 36, dur: 0.22, gain: 0.09, delay: 0.18, type: 'sine' })
        break
      case 'wave':
        noise({ dur: 0.24, gain: 0.045, freq: 1100, freqTo: 2100, q: 1.5, attack: 0.03 })
        break
      case 'point':
        noise({ dur: 0.18, gain: 0.035, freq: 900, freqTo: 1600, q: 1.6, attack: 0.03 })
        break
      // 吃：几口咀嚼
      case 'eat':
        for (let i = 0; i < 4; i++) {
          noise({ dur: 0.06, gain: 0.055, freq: rnd(1500, 2600), q: 1.7, delay: i * 0.15 })
        }
        break
      default:
        break
    }
  },

  // ---------------------------------------------------------------- 活物
  /** 鸡：两声「咯、咯」，第二声掉下去 */
  cluck() {
    const base = rnd(430, 620)
    for (const d of [0, 0.12]) {
      tone({ freq: base, to: base * 0.6, dur: 0.09, gain: 0.1, type: 'sawtooth', cut: 1300, delay: d })
      noise({ dur: 0.06, gain: 0.03, freq: 1800, q: 2, delay: d })
    }
  },

  /** 狗：一声短促的低吼式叫 */
  bark() {
    noise({ dur: 0.1, gain: 0.13, freq: 520, q: 3 })
    tone({ freq: 200, to: 120, dur: 0.13, gain: 0.1, type: 'sawtooth', cut: 600 })
  },

  /** 狗被摸时的鼻音 */
  whine() {
    tone({ freq: 780, to: 520, dur: 0.42, gain: 0.05, type: 'sine', vib: 14 })
  },

  /** 猫：拖长的「喵」，带颤音 */
  meow() {
    tone({ freq: 560, to: 900, dur: 0.18, gain: 0.07, type: 'sawtooth', cut: 1500, vib: 16 })
    tone({ freq: 900, to: 520, dur: 0.3, gain: 0.06, type: 'sawtooth', cut: 1200, vib: 12, delay: 0.16 })
  },

  /** 麻雀：两三声短促的高频啾 */
  chirp() {
    const n = 2 + Math.floor(Math.random() * 3)
    for (let i = 0; i < n; i++) {
      const f = rnd(2900, 4000)
      tone({ freq: f, to: f * 1.35, dur: 0.045, gain: 0.045, delay: i * 0.075 })
    }
  },

  // ---------------------------------------------------------------- 场景
  /** 铁门/门轴吱呀 */
  creak() {
    tone({ freq: 140, to: 235, dur: 0.55, gain: 0.05, type: 'sawtooth', cut: 800, vib: 9 })
    noise({ dur: 0.5, gain: 0.05, freq: 1400, freqTo: 700, q: 2, attack: 0.06 })
  },

  /** 压水：铁手柄的干涩声 + 出水 */
  pump() {
    tone({ freq: 120, to: 190, dur: 0.3, gain: 0.05, type: 'sawtooth', cut: 700 })
    noise({ dur: 0.55, gain: 0.09, type: 'highpass', freq: 1100, q: 0.6, delay: 0.12 })
    for (let i = 0; i < 4; i++) {
      noise({ dur: 0.06, gain: 0.05, freq: rnd(900, 1500), q: 2, delay: 0.2 + i * 0.1 })
    }
  },

  /** 打水漂：入水 */
  splash() {
    noise({ dur: 0.32, gain: 0.1, type: 'highpass', freq: 700, freqTo: 2600, q: 0.6 })
    tone({ freq: 300, to: 120, dur: 0.18, gain: 0.05, cut: 900 })
  },

  /** 玻璃球碰撞 */
  clink() {
    tone({ freq: 1900, dur: 0.08, gain: 0.06, type: 'triangle' })
    tone({ freq: 2760, dur: 0.05, gain: 0.035, type: 'triangle', delay: 0.015 })
  },

  /** 一竿子打在树上，叶子哗啦 */
  rustle() {
    noise({ dur: 0.15, gain: 0.08, type: 'lowpass', freq: 500, q: 1 })
    for (let i = 0; i < 6; i++) {
      noise({ dur: 0.18, gain: 0.035, type: 'highpass', freq: rnd(2200, 4200), delay: 0.08 + i * 0.07 })
    }
  },

  // ---------------------------------------------------------------- 环境活物
  /**
   * 没人管的时候，院子里偶尔有动静：鸡叫、麻雀啾、狗哼、猫喵。
   * 按距离衰减，太远就不出声，免得像音效试听。
   */
  update(dt: number, px: number, pz: number) {
    if (!ac || muted || ac.state !== 'running') return
    chatter -= dt
    if (chatter > 0) return
    chatter = rnd(4.5, 11)

    const spots: [number, number, () => void][] = [
      [8.2, 5.4, sfx.cluck],
      [8.2, 5.4, sfx.cluck],
      [-4.3, 8.6, sfx.chirp],
      [-11, 2.2, sfx.chirp],
      [-8.5, 6.9, Math.random() < 0.5 ? sfx.whine : sfx.bark],
      [8.6, 0, sfx.meow],
    ]
    const [x, z, play] = spots[Math.floor(Math.random() * spots.length)]
    const v = Math.pow(Math.max(0, 1 - Math.hypot(x - px, z - pz) / 26), 1.6)
    if (v > 0.06) withVol(v, play)
  },
}
