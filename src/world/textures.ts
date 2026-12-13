/**
 * 程序化水彩贴图。
 *
 * 整套美术风格的第一层在这里：所有表面都是运行时用 Canvas 2D 画出来的，
 * 不是照片、不是 PBR。核心做法是「基础图案 + 大块晕染 + 细颗粒」三层叠加，
 * 让颜色像水彩一样不匀、边缘像纸一样软。
 *
 * 好处：没有素材依赖，512 的贴图就够，显存和带宽都很省。
 */
import * as THREE from 'three'

type Rand = () => number

function makeRand(seed: number): Rand {
  let s = (seed >>> 0) || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function noiseGrid(n: number, rand: Rand): Float32Array {
  const g = new Float32Array(n * n)
  for (let i = 0; i < g.length; i++) g[i] = rand()
  return g
}

function sampleGrid(g: Float32Array, n: number, u: number, v: number): number {
  const x = u * n
  const y = v * n
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const x0 = ((xi % n) + n) % n
  const y0 = ((yi % n) + n) % n
  const x1 = (x0 + 1) % n
  const y1 = (y0 + 1) % n
  let tx = x - xi
  let ty = y - yi
  tx = tx * tx * (3 - 2 * tx)
  ty = ty * ty * (3 - 2 * ty)
  const a = g[y0 * n + x0]
  const b = g[y0 * n + x1]
  const c = g[y1 * n + x0]
  const d = g[y1 * n + x1]
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty
}

function fbm(g: Float32Array, n: number, u: number, v: number, oct: number): number {
  let sum = 0
  let amp = 0.5
  let f = 1
  let norm = 0
  for (let i = 0; i < oct; i++) {
    sum += amp * sampleGrid(g, n, u * f, v * f)
    norm += amp
    amp *= 0.5
    f *= 2
  }
  return sum / norm
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

function createCanvas(size: number) {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')
  return { c, ctx }
}

/** 给整张贴图叠一层「颜料不匀 + 纸纹」，这是水彩感的关键 */
function watercolorPass(
  ctx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  blotStrength = 0.22,
  grainStrength = 0.14,
) {
  const img = ctx.getImageData(0, 0, size, size)
  const d = img.data
  const rand = makeRand(seed)
  const gBlot = noiseGrid(10, rand)
  const gGrain = noiseGrid(48, rand)
  const gEdge = noiseGrid(24, rand)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size
      const blot = fbm(gBlot, 10, u, v, 4) - 0.5
      const grain = fbm(gGrain, 48, u, v, 3) - 0.5
      const edge = fbm(gEdge, 24, u, v, 2) - 0.5
      const m = blot * blotStrength * 2 + grain * grainStrength + edge * 0.06

      const i = (y * size + x) * 4
      const lift = m * 30
      d[i] = clamp255(d[i] * (1 + m * 0.9) + lift)
      d[i + 1] = clamp255(d[i + 1] * (1 + m * 0.9) + lift)
      d[i + 2] = clamp255(d[i + 2] * (1 + m * 0.8) + lift * 0.9)
    }
  }
  ctx.putImageData(img, 0, 0)
}

function toTexture(c: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat, repeat)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

/** 红砖墙：一块块错缝，每块深浅不同 */
export function makeBrickTexture(): THREE.CanvasTexture {
  const S = 512
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(1337)
  const gBrick = noiseGrid(64, rand)

  ctx.fillStyle = '#c2b5a1'
  ctx.fillRect(0, 0, S, S)

  const BW = 64
  const BH = 16
  const GAP = 3
  for (let row = 0; row < S / BH; row++) {
    const offset = row % 2 ? -BW / 2 : 0
    for (let col = -1; col < S / BW + 1; col++) {
      const x = col * BW + offset
      const y = row * BH
      const n = fbm(gBrick, 64, (col * 0.41 + row * 0.17) % 1, (row * 0.29) % 1, 3)
      const base = 0.76 + n * 0.3
      const r = Math.round(180 * base)
      const g = Math.round(111 * base)
      const b = Math.round(82 * base)
      ctx.fillStyle = `rgb(${r},${g},${b})`
      ctx.fillRect(x + GAP / 2, y + GAP / 2, BW - GAP, BH - GAP)

      // 砖面一点高光，制造粗糙的立体感
      ctx.fillStyle = `rgba(255, 236, 210, ${0.05 + n * 0.07})`
      ctx.fillRect(x + GAP / 2, y + GAP / 2, BW - GAP, 2)
    }
  }

  watercolorPass(ctx, S, 2201, 0.2, 0.16)
  return toTexture(c, 1)
}

/** 夯实的黄土院子地面 */
export function makeDirtTexture(): THREE.CanvasTexture {
  const S = 512
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(99)
  const gBig = noiseGrid(8, rand)

  ctx.fillStyle = '#a2906c'
  ctx.fillRect(0, 0, S, S)

  // 大块的深浅，像被踩出来的路
  const img = ctx.getImageData(0, 0, S, S)
  const d = img.data
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const n = fbm(gBig, 8, u, v, 4) - 0.5
      const i = (y * S + x) * 4
      d[i] = clamp255(d[i] + n * 46)
      d[i + 1] = clamp255(d[i + 1] + n * 40)
      d[i + 2] = clamp255(d[i + 2] + n * 30)
    }
  }
  ctx.putImageData(img, 0, 0)

  // 小石子
  for (let i = 0; i < 260; i++) {
    const x = rand() * S
    const y = rand() * S
    const r = 0.6 + rand() * 1.8
    const l = 130 + rand() * 60
    ctx.fillStyle = `rgba(${l},${l * 0.94},${l * 0.82},${0.35 + rand() * 0.3})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  watercolorPass(ctx, S, 4404, 0.17, 0.18)
  return toTexture(c, 1)
}

/** 红瓦屋面：一垄一垄 */
export function makeRoofTexture(): THREE.CanvasTexture {
  const S = 512
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(777)
  const gRow = noiseGrid(32, rand)

  ctx.fillStyle = '#7e3f31'
  ctx.fillRect(0, 0, S, S)

  const PITCH = 32
  for (let i = 0; i < S / PITCH; i++) {
    const x = i * PITCH
    const n = fbm(gRow, 32, (i * 0.13) % 1, 0.5, 3)
    const shade = 0.78 + n * 0.5
    const grd = ctx.createLinearGradient(x, 0, x + PITCH, 0)
    grd.addColorStop(0, `rgba(0,0,0,0.34)`)
    grd.addColorStop(0.34, `rgba(255,190,150,${0.1 * shade})`)
    grd.addColorStop(0.72, `rgba(255,205,170,${0.16 * shade})`)
    grd.addColorStop(1, `rgba(0,0,0,0.3)`)
    ctx.fillStyle = grd
    ctx.fillRect(x, 0, PITCH, S)
  }

  // 横向的瓦片压边
  for (let y = 0; y < S; y += 42) {
    ctx.fillStyle = 'rgba(40,18,12,0.16)'
    ctx.fillRect(0, y, S, 2)
  }

  watercolorPass(ctx, S, 6611, 0.18, 0.15)
  return toTexture(c, 1)
}

/** 老木门 / 窗棂 */
export function makeWoodTexture(): THREE.CanvasTexture {
  const S = 256
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(321)

  ctx.fillStyle = '#6b4a30'
  ctx.fillRect(0, 0, S, S)

  for (let i = 0; i < 70; i++) {
    const y = rand() * S
    ctx.beginPath()
    ctx.moveTo(0, y)
    for (let x = 0; x <= S; x += 8) {
      ctx.lineTo(x, y + Math.sin((x + i * 13) * 0.035) * 3.2 + (rand() - 0.5) * 1.6)
    }
    ctx.strokeStyle = `rgba(${30 + rand() * 40},${18 + rand() * 26},${10 + rand() * 18},${0.14 + rand() * 0.2})`
    ctx.lineWidth = 0.7 + rand() * 1.6
    ctx.stroke()
  }

  watercolorPass(ctx, S, 8822, 0.2, 0.14)
  return toTexture(c, 1)
}

/** 白灰抹的院墙 */
export function makePlasterTexture(): THREE.CanvasTexture {
  const S = 256
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(555)

  ctx.fillStyle = '#c9bda6'
  ctx.fillRect(0, 0, S, S)

  // 掉皮的斑块
  for (let i = 0; i < 26; i++) {
    const x = rand() * S
    const y = rand() * S
    const r = 6 + rand() * 26
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(${150 + rand() * 20},${132 + rand() * 18},${108 + rand() * 16},${0.24 + rand() * 0.26})`
    ctx.fill()
  }

  watercolorPass(ctx, S, 3311, 0.24, 0.16)
  return toTexture(c, 1)
}

/** 树冠用的软斑叶色，带透明边 */
export function makeLeafTexture(): THREE.CanvasTexture {
  const S = 128
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(1234)

  ctx.clearRect(0, 0, S, S)
  for (let i = 0; i < 90; i++) {
    const x = rand() * S
    const y = rand() * S
    const r = 3 + rand() * 9
    const g = 70 + rand() * 70
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(${g * 0.55},${g},${g * 0.42},${0.28 + rand() * 0.4})`
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** 水彩天空：上蓝下暖，交界处像颜料晕开 */
export function makeSkyTexture(): THREE.CanvasTexture {
  const W = 512
  const H = 512
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  const rand = makeRand(2024)

  const grd = ctx.createLinearGradient(0, 0, 0, H)
  grd.addColorStop(0.0, '#7ba3c4')
  grd.addColorStop(0.42, '#adc4d2')
  grd.addColorStop(0.68, '#d8d2c0')
  grd.addColorStop(1.0, '#e8dcc4')
  ctx.fillStyle = grd
  ctx.fillRect(0, 0, W, H)

  // 云
  for (let i = 0; i < 22; i++) {
    const cx = rand() * W
    const cy = rand() * H * 0.55
    const rw = 26 + rand() * 90
    const rh = 10 + rand() * 26
    ctx.beginPath()
    ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(255,253,246,${0.1 + rand() * 0.26})`
    ctx.fill()
  }

  watercolorPass(ctx, W, 9090, 0.12, 0.09)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.needsUpdate = true
  return tex
}
