/**
 * 程序化贴图（治愈写实版）。
 *
 * 上一版走的是「水彩老照片」：低分辨率 + 强烈晕染 + 纸纹，结果看起来像像素游戏。
 * 这一版改成：干净的颜色 + 足够的分辨率 + 法线贴图。
 *
 * 「真实感」的绝大部分来自法线贴图，不是来自颜色。砖缝有凹凸、瓦垄有弧度、
 * 木门有起伏，光打上去才会有一层层的变化——这才是「光影」的来源。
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
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建 2D 画布')
  return { c, ctx }
}

/** 很轻的一层材质不匀，只为了让大块颜色不死板 */
function tonePass(ctx: CanvasRenderingContext2D, size: number, seed: number, strength = 0.07) {
  const img = ctx.getImageData(0, 0, size, size)
  const d = img.data
  const rand = makeRand(seed)
  const gBlot = noiseGrid(12, rand)
  const gGrain = noiseGrid(64, rand)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size
      const blot = (fbm(gBlot, 12, u, v, 4) - 0.5) * strength
      const grain = (fbm(gGrain, 64, u, v, 3) - 0.5) * strength * 0.55
      const m = 1 + blot + grain

      const i = (y * size + x) * 4
      d[i] = clamp255(d[i] * m)
      d[i + 1] = clamp255(d[i + 1] * m)
      d[i + 2] = clamp255(d[i + 2] * m)
    }
  }
  ctx.putImageData(img, 0, 0)
}

/**
 * 从颜色图算出法线图。
 * 用灰度当高度：亮的地方高，暗的地方低。Sobel 简化版。
 */
function makeNormalFromCanvas(src: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const size = src.width
  const sctx = src.getContext('2d', { willReadFrequently: true })
  if (!sctx) throw new Error('无法读取画布')
  const data = sctx.getImageData(0, 0, size, size).data

  const height = (x: number, y: number) => {
    const xi = ((x % size) + size) % size
    const yi = ((y % size) + size) % size
    const i = (yi * size + xi) * 4
    return (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255
  }

  const out = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (height(x + 1, y) - height(x - 1, y)) * strength
      const dy = (height(x, y + 1) - height(x, y - 1)) * strength
      const nx = -dx
      const ny = -dy
      const nz = 1
      const len = Math.hypot(nx, ny, nz)
      const i = (y * size + x) * 4
      out[i] = (nx / len) * 0.5 * 255 + 127.5
      out[i + 1] = (ny / len) * 0.5 * 255 + 127.5
      out[i + 2] = (nz / len) * 0.5 * 255 + 127.5
      out[i + 3] = 255
    }
  }

  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(size, size)
  img.data.set(out)
  ctx.putImageData(img, 0, 0)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.NoColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

export interface SurfaceMaps {
  map: THREE.CanvasTexture
  normalMap: THREE.CanvasTexture
}

/** 红砖墙。1024 对应 2 米，一块砖 0.25 米——尺度是真的 */
export function makeBrickMaps(): SurfaceMaps {
  const S = 1024
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(1337)
  const gBrick = noiseGrid(128, rand)

  // 灰缝
  ctx.fillStyle = '#cfc4b2'
  ctx.fillRect(0, 0, S, S)

  const BW = 128
  const BH = 32
  const GAP = 5
  for (let row = 0; row < S / BH; row++) {
    const offset = row % 2 ? -BW / 2 : 0
    for (let col = -1; col < S / BW + 1; col++) {
      const x = col * BW + offset
      const y = row * BH
      const n = fbm(gBrick, 128, (col * 0.37 + row * 0.19) % 1, (row * 0.31) % 1, 3)
      // 干净的砖红，只有很小的随机差
      const base = 0.94 + n * 0.14
      const r = Math.round(178 * base)
      const g = Math.round(104 * base)
      const b = Math.round(78 * base)
      ctx.fillStyle = `rgb(${r},${g},${b})`
      ctx.fillRect(x + GAP / 2, y + GAP / 2, BW - GAP, BH - GAP)

      // 上沿一点高光，下沿一点暗——让砖看起来是凸出来的
      ctx.fillStyle = `rgba(255, 236, 214, 0.16)`
      ctx.fillRect(x + GAP / 2, y + GAP / 2, BW - GAP, 3)
      ctx.fillStyle = `rgba(70, 32, 20, 0.14)`
      ctx.fillRect(x + GAP / 2, y + BH - GAP / 2 - 3, BW - GAP, 3)
    }
  }

  // 雨水沿墙流下来的痕迹——墙面「旧」的感觉主要来自这里
  for (let i = 0; i < 18; i++) {
    const x = rand() * S
    const w = 10 + rand() * 34
    const hh = S * (0.35 + rand() * 0.55)
    const grd = ctx.createLinearGradient(0, 0, 0, hh)
    grd.addColorStop(0, `rgba(56, 38, 28, ${0.05 + rand() * 0.07})`)
    grd.addColorStop(1, 'rgba(56, 38, 28, 0)')
    ctx.fillStyle = grd
    ctx.fillRect(x, 0, w, hh)
  }

  tonePass(ctx, S, 2201, 0.06)
  return { map: toTexture(c), normalMap: makeNormalFromCanvas(c, 2.6) }
}

/** 院子里夯实的土。干净、浅、有一点踩踏的痕迹 */
export function makeDirtMaps(): SurfaceMaps {
  const S = 1024
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(99)
  const gBig = noiseGrid(10, rand)

  ctx.fillStyle = '#c9b389'
  ctx.fillRect(0, 0, S, S)

  const img = ctx.getImageData(0, 0, S, S)
  const d = img.data
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const n = fbm(gBig, 10, u, v, 4) - 0.5
      const i = (y * S + x) * 4
      d[i] = clamp255(d[i] + n * 22)
      d[i + 1] = clamp255(d[i + 1] + n * 20)
      d[i + 2] = clamp255(d[i + 2] + n * 16)
    }
  }
  ctx.putImageData(img, 0, 0)

  // 细小的沙粒
  for (let i = 0; i < 1600; i++) {
    const x = rand() * S
    const y = rand() * S
    const r = 0.5 + rand() * 1.1
    const l = 150 + rand() * 50
    ctx.fillStyle = `rgba(${l},${l * 0.95},${l * 0.84},${0.18 + rand() * 0.2})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  tonePass(ctx, S, 4404, 0.07)
  return { map: toTexture(c), normalMap: makeNormalFromCanvas(c, 1.1) }
}

/** 红瓦屋面。一垄一垄，有圆柱面的明暗 */
export function makeRoofMaps(): SurfaceMaps {
  const S = 1024
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(777)
  const gRow = noiseGrid(64, rand)

  ctx.fillStyle = '#a3563a'
  ctx.fillRect(0, 0, S, S)

  const PITCH = 64
  for (let i = 0; i < S / PITCH; i++) {
    const x = i * PITCH
    const n = fbm(gRow, 64, (i * 0.11) % 1, 0.5, 3)
    const shade = 0.9 + n * 0.2
    const grd = ctx.createLinearGradient(x, 0, x + PITCH, 0)
    grd.addColorStop(0.0, `rgba(40,16,10,0.42)`)
    grd.addColorStop(0.16, `rgba(120,58,40,0.10)`)
    grd.addColorStop(0.42, `rgba(255,196,158,${0.20 * shade})`)
    grd.addColorStop(0.66, `rgba(255,188,150,${0.10 * shade})`)
    grd.addColorStop(0.88, `rgba(60,24,14,0.16)`)
    grd.addColorStop(1.0, `rgba(40,16,10,0.42)`)
    ctx.fillStyle = grd
    ctx.fillRect(x, 0, PITCH, S)
  }

  // 横向的瓦片接缝
  for (let y = 0; y < S; y += 84) {
    ctx.fillStyle = 'rgba(46,20,12,0.22)'
    ctx.fillRect(0, y, S, 3)
    ctx.fillStyle = 'rgba(255, 210, 176, 0.10)'
    ctx.fillRect(0, y + 3, S, 5)
  }

  tonePass(ctx, S, 6611, 0.06)
  return { map: toTexture(c), normalMap: makeNormalFromCanvas(c, 2.2) }
}

/** 老木门 / 窗棂 */
export function makeWoodMaps(): SurfaceMaps {
  const S = 512
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(321)

  ctx.fillStyle = '#7b5738'
  ctx.fillRect(0, 0, S, S)

  for (let i = 0; i < 110; i++) {
    const y = rand() * S
    ctx.beginPath()
    ctx.moveTo(0, y)
    for (let x = 0; x <= S; x += 6) {
      ctx.lineTo(x, y + Math.sin((x + i * 13) * 0.031) * 3.4 + (rand() - 0.5) * 1.4)
    }
    ctx.strokeStyle = `rgba(${34 + rand() * 34},${20 + rand() * 22},${10 + rand() * 16},${0.12 + rand() * 0.16})`
    ctx.lineWidth = 0.6 + rand() * 1.5
    ctx.stroke()
  }

  tonePass(ctx, S, 8822, 0.06)
  return { map: toTexture(c), normalMap: makeNormalFromCanvas(c, 1.4) }
}

/** 白灰抹的院墙 */
export function makePlasterMaps(): SurfaceMaps {
  const S = 512
  const { c, ctx } = createCanvas(S)
  const rand = makeRand(555)

  ctx.fillStyle = '#ded3bd'
  ctx.fillRect(0, 0, S, S)

  for (let i = 0; i < 18; i++) {
    const x = rand() * S
    const y = rand() * S
    const r = 8 + rand() * 30
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(${186 + rand() * 18},${172 + rand() * 16},${148 + rand() * 14},${0.16 + rand() * 0.16})`
    ctx.fill()
  }

  tonePass(ctx, S, 3311, 0.06)
  return { map: toTexture(c), normalMap: makeNormalFromCanvas(c, 0.9) }
}

/** 水彩天空：干净透亮，上蓝下暖 */
export function makeSkyTexture(): THREE.CanvasTexture {
  const W = 1024
  const H = 512
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  const rand = makeRand(2024)

  const grd = ctx.createLinearGradient(0, 0, 0, H)
  grd.addColorStop(0.0, '#5b97ca')
  grd.addColorStop(0.30, '#84b2d8')
  grd.addColorStop(0.52, '#b0cde0')
  grd.addColorStop(0.70, '#d7dfdd')
  grd.addColorStop(1.0, '#ece3d0')
  ctx.fillStyle = grd
  ctx.fillRect(0, 0, W, H)

  // 云：一堆重叠的椭圆，软边
  for (let i = 0; i < 34; i++) {
    const cx = rand() * W
    const cy = rand() * H * 0.52
    const rw = 36 + rand() * 120
    const rh = 12 + rand() * 30
    const grd2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rw, rh))
    grd2.addColorStop(0, `rgba(255,253,248,${0.18 + rand() * 0.3})`)
    grd2.addColorStop(1, 'rgba(255,253,248,0)')
    ctx.fillStyle = grd2
    ctx.beginPath()
    ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.needsUpdate = true
  return tex
}
