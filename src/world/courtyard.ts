/**
 * 一个冀中平原的砖瓦院。
 *
 * 布局（俯视，+Z 是南，-Z 是北）：
 *
 *            ┌──────── 正房（三间，北房）────────┐   z = -10 … -4
 *            │                                    │
 *   柴火垛   │                                    │  东厢房（灶房）
 *            │              院子                  │
 *   枣树     │                                    │  压水井 / 水缸
 *            │            影壁                    │
 *            └────────── 门楼（朝南）─────────────┘   z = 11
 *
 * 所有静态几何按材质合批，整座院子最终只有 5～6 个 draw call。
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  makeBrickMaps,
  makeDirtMaps,
  makeRoofMaps,
  makeWoodMaps,
  makePlasterMaps,
  type SurfaceMaps,
} from './textures'

export interface BoxCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface CourtyardResult {
  root: THREE.Group
  colliders: BoxCollider[]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
}

/** 收集几何、按材质合并 */
class Batcher {
  private groups = new Map<THREE.Material, THREE.BufferGeometry[]>()

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix?: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo
    if (matrix) g.applyMatrix4(matrix)
    const list = this.groups.get(mat)
    if (list) list.push(g)
    else this.groups.set(mat, [g])
  }

  build(parent: THREE.Object3D, castShadow = true, receiveShadow = true) {
    for (const [mat, geos] of this.groups) {
      if (!geos.length) continue
      const merged = mergeGeometries(geos, false)
      if (!merged) continue
      merged.computeBoundingSphere()
      const mesh = new THREE.Mesh(merged, mat)
      mesh.castShadow = castShadow
      mesh.receiveShadow = receiveShadow
      merged.dispose()
      parent.add(mesh)
    }
    this.groups.clear()
  }
}

/** 一块墙。UV 按真实尺寸缩放，保证砖的尺度到处都是对的 */
function wallGeo(w: number, h: number, uvPerMeter = 0.5): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h)
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * w * uvPerMeter, uv.getY(i) * h * uvPerMeter)
  }
  return g
}

/** 双坡屋顶：屋脊沿 X 方向 */
function gableRoofGeo(w: number, d: number, h: number, uvPerMeter = 0.5): THREE.BufferGeometry {
  const hw = w / 2
  const hd = d / 2
  const pos: number[] = []
  const uvs: number[] = []
  const nrm: number[] = []

  const tri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
  ) => {
    pos.push(...a, ...b, ...c)
    uvs.push(a[0] * uvPerMeter, a[2] * uvPerMeter, b[0] * uvPerMeter, b[2] * uvPerMeter, c[0] * uvPerMeter, c[2] * uvPerMeter)
    const va = new THREE.Vector3(...a)
    const vb = new THREE.Vector3(...b)
    const vc = new THREE.Vector3(...c)
    const n = new THREE.Vector3().subVectors(vb, va).cross(new THREE.Vector3().subVectors(vc, va)).normalize()
    nrm.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z)
  }

  // 南坡
  tri([-hw, 0, hd], [hw, 0, hd], [hw, h, 0])
  tri([-hw, 0, hd], [hw, h, 0], [-hw, h, 0])
  // 北坡
  tri([hw, 0, -hd], [-hw, 0, -hd], [-hw, h, 0])
  tri([hw, 0, -hd], [-hw, h, 0], [hw, h, 0])
  // 两端山墙的三角形（瓦色，收边）
  tri([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, 0])
  tri([hw, 0, hd], [hw, 0, -hd], [hw, h, 0])

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  return g
}

const M = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)
const MY = (y: number) => new THREE.Matrix4().makeRotationY(y)

export function buildCourtyard(): CourtyardResult {
  const root = new THREE.Group()
  root.name = 'courtyard'
  const batcher = new Batcher()
  const colliders: BoxCollider[] = []

  // ---- 材质（全部共享，靠 UV 控制尺度，这样才能合批）----
  // ---- 材质（PBR + 法线贴图，靠 scene.environment 拿环境光）----
  const brickMaps = makeBrickMaps()
  const dirtMaps = makeDirtMaps()
  const roofMaps = makeRoofMaps()
  const woodMaps = makeWoodMaps()
  const plasterMaps = makePlasterMaps()

  const surface = (maps: SurfaceMaps, roughness: number, normalStrength: number) =>
    new THREE.MeshStandardMaterial({
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(normalStrength, normalStrength),
      roughness,
      metalness: 0,
    })

  const brickMat = surface(brickMaps, 0.92, 0.9)
  const dirtMat = surface(dirtMaps, 1.0, 0.45)
  const roofMat = surface(roofMaps, 0.86, 1.0)
  const woodMat = surface(woodMaps, 0.78, 0.75)
  const plasterMat = surface(plasterMaps, 0.95, 0.4)

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xa8a094, roughness: 0.9, metalness: 0 })
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x332b22, roughness: 0.85, metalness: 0 })
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x7c807a, roughness: 0.55, metalness: 0.65 })
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x6f8a42, roughness: 0.95, metalness: 0 })
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x819a4d, roughness: 0.95, metalness: 0 })
  // 窗玻璃：粗糙度很低，会把天空反射进来——这一条比任何贴图都更能让人相信「那是窗户」
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x3a4750,
    roughness: 0.12,
    metalness: 0.25,
    envMapIntensity: 2.0,
  })
  // 院子里的砖路：被踩了一夏天，比墙上的砖暗、旧
  const pathMat = new THREE.MeshStandardMaterial({
    map: brickMaps.map,
    normalMap: brickMaps.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    color: 0xa89888,
    roughness: 0.97,
    metalness: 0,
  })

  // ---- 地面 ----
  {
    const g = new THREE.PlaneGeometry(26, 26)
    const uv = g.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.5, uv.getY(i) * 2.5)
    batcher.add(g, dirtMat, new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(M(0, 0, 0)))
  }

  // ---- 院子中间那条砖路：从门楼一直铺到正房门口 ----
  {
    const g = new THREE.PlaneGeometry(0.98, 15)
    const uv = g.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 7.5)
    batcher.add(
      g,
      pathMat,
      new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(M(0, 0.012, 3.5)),
    )
  }

  // ---- 院墙 ----
  const WALL_H = 2.2
  const T = 0.35
  const X = 11
  const Z = 11
  {
    // 北墙
    batcher.add(new THREE.BoxGeometry(X * 2, WALL_H, T), plasterMat, M(0, WALL_H / 2, -Z))
    // 西墙
    batcher.add(new THREE.BoxGeometry(T, WALL_H, Z * 2), plasterMat, M(-X, WALL_H / 2, 0))
    // 东墙
    batcher.add(new THREE.BoxGeometry(T, WALL_H, Z * 2), plasterMat, M(X, WALL_H / 2, 0))
    // 南墙（中间留门洞）
    const gateHalf = 1.7
    const segW = X - gateHalf
    batcher.add(new THREE.BoxGeometry(segW, WALL_H, T), plasterMat, M(-(gateHalf + segW / 2), WALL_H / 2, Z))
    batcher.add(new THREE.BoxGeometry(segW, WALL_H, T), plasterMat, M(gateHalf + segW / 2, WALL_H / 2, Z))
    // 门洞上方的过梁
    batcher.add(new THREE.BoxGeometry(gateHalf * 2, WALL_H - 2.4, T), plasterMat, M(0, 2.4 + (WALL_H - 2.4) / 2, Z))

    // 墙顶压砖（一道深色,让轮廓清楚）
    const capH = 0.12
    batcher.add(new THREE.BoxGeometry(X * 2 + 0.2, capH, T + 0.14), brickMat, M(0, WALL_H + capH / 2, -Z))
    batcher.add(new THREE.BoxGeometry(T + 0.14, capH, Z * 2 + 0.2), brickMat, M(-X, WALL_H + capH / 2, 0))
    batcher.add(new THREE.BoxGeometry(T + 0.14, capH, Z * 2 + 0.2), brickMat, M(X, WALL_H + capH / 2, 0))
  }

  // ---- 正房（北房，三间）----
  {
    const W = 12
    const D = 6
    const EAVE = 3.2
    const cz = -7

    // 台基
    batcher.add(new THREE.BoxGeometry(W + 0.6, 0.4, D + 0.6), brickMat, M(0, 0.2, cz))
    // 正面墙
    batcher.add(wallGeo(W, EAVE), brickMat, M(0, EAVE / 2 + 0.4, cz + D / 2))
    // 两侧山墙
    batcher.add(wallGeo(D, EAVE), brickMat, new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(M(-W / 2, EAVE / 2 + 0.4, cz)))
    batcher.add(wallGeo(D, EAVE), brickMat, new THREE.Matrix4().makeRotationY(-Math.PI / 2).premultiply(M(W / 2, EAVE / 2 + 0.4, cz)))
    // 屋顶
    batcher.add(gableRoofGeo(W + 0.6, D + 0.7, 1.5), roofMat, M(0, EAVE + 0.4, cz))
    // 挑檐：北方砖房的檐口出挑不大，五十公分左右，主要是给墙面上留一道影
    batcher.add(new THREE.BoxGeometry(W + 1.0, 0.14, 0.5), roofMat, M(0, EAVE + 0.4, cz + D / 2 + 0.2))
    batcher.add(new THREE.BoxGeometry(0.5, 0.14, D + 0.95), roofMat, M(-W / 2 - 0.2, EAVE + 0.4, cz))
    batcher.add(new THREE.BoxGeometry(0.5, 0.14, D + 0.95), roofMat, M(W / 2 + 0.2, EAVE + 0.4, cz))
    // 屋脊
    batcher.add(new THREE.BoxGeometry(W + 1.0, 0.16, 0.3), roofMat, M(0, EAVE + 0.4 + 1.55, cz))

    // 门窗（贴在墙面上的一层薄片，M0 不掏真洞）
    const fz = cz + D / 2 + 0.02
    // 中间双扇门
    batcher.add(new THREE.BoxGeometry(1.15, 2.15, 0.06), woodMat, M(0, 0.4 + 1.075, fz))
    batcher.add(new THREE.BoxGeometry(1.15, 0.06, 0.07), darkMat, M(0, 0.4 + 2.16, fz))
    // 两侧窗：玻璃 + 木框 + 十字棂 + 窗台
    const winW = 1.5
    const winH = 1.25
    for (const wx of [-3.4, 3.4]) {
      batcher.add(new THREE.BoxGeometry(winW - 0.14, winH - 0.14, 0.02), glassMat, M(wx, 1.75, fz - 0.015))
      // 窗框
      batcher.add(new THREE.BoxGeometry(winW, 0.1, 0.11), woodMat, M(wx, 1.75 + winH / 2 - 0.05, fz))
      batcher.add(new THREE.BoxGeometry(winW, 0.1, 0.11), woodMat, M(wx, 1.75 - winH / 2 + 0.05, fz))
      batcher.add(new THREE.BoxGeometry(0.1, winH, 0.11), woodMat, M(wx - winW / 2 + 0.05, 1.75, fz))
      batcher.add(new THREE.BoxGeometry(0.1, winH, 0.11), woodMat, M(wx + winW / 2 - 0.05, 1.75, fz))
      // 十字棂
      batcher.add(new THREE.BoxGeometry(0.045, winH - 0.2, 0.07), woodMat, M(wx, 1.75, fz + 0.005))
      batcher.add(new THREE.BoxGeometry(winW - 0.2, 0.045, 0.07), woodMat, M(wx, 1.75, fz + 0.005))
      // 窗台
      batcher.add(new THREE.BoxGeometry(winW + 0.24, 0.07, 0.2), stoneMat, M(wx, 1.75 - winH / 2 - 0.035, fz + 0.05))
    }
    // 门墩
    batcher.add(new THREE.BoxGeometry(0.3, 0.5, 0.4), stoneMat, M(-0.78, 0.65, fz))
    batcher.add(new THREE.BoxGeometry(0.3, 0.5, 0.4), stoneMat, M(0.78, 0.65, fz))

    // 烟囱
    batcher.add(new THREE.BoxGeometry(0.5, 1.5, 0.5), brickMat, M(-4.2, EAVE + 0.4 + 1.1, cz - 1.4))

    colliders.push({ minX: -W / 2 - 0.3, maxX: W / 2 + 0.3, minZ: cz - D / 2 - 0.3, maxZ: cz + D / 2 + 0.3 })
  }

  // ---- 东厢房（灶房）----
  {
    const W = 3.6
    const D = 6
    const EAVE = 2.6
    const cx = 8.6
    const cz = 0

    batcher.add(new THREE.BoxGeometry(W + 0.4, 0.3, D + 0.4), brickMat, M(cx, 0.15, cz))
    // 朝西的正面墙
    batcher.add(wallGeo(D, EAVE), brickMat, new THREE.Matrix4().makeRotationY(-Math.PI / 2).premultiply(M(cx - W / 2, EAVE / 2 + 0.3, cz)))
    // 南北山墙
    batcher.add(wallGeo(W, EAVE), brickMat, M(cx, EAVE / 2 + 0.3, cz - D / 2))
    batcher.add(wallGeo(W, EAVE), brickMat, M(cx, EAVE / 2 + 0.3, cz + D / 2))
    // 屋顶（脊沿 Z）
    batcher.add(gableRoofGeo(D + 0.8, W + 0.8, 1.1), roofMat, new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(M(cx, EAVE + 0.3, cz)))

    // 门
    batcher.add(new THREE.BoxGeometry(0.06, 1.95, 0.95), woodMat, M(cx - W / 2 - 0.02, 0.3 + 0.975, cz + 0.6))

    colliders.push({ minX: cx - W / 2 - 0.3, maxX: X - 0.2, minZ: cz - D / 2 - 0.3, maxZ: cz + D / 2 + 0.3 })
  }

  // ---- 门楼 + 木门 ----
  {
    const gz = Z
    const GW = 3.6
    const GH = 3.1
    // 两侧门垛
    batcher.add(new THREE.BoxGeometry(0.5, GH, 0.6), brickMat, M(-GW / 2, GH / 2, gz))
    batcher.add(new THREE.BoxGeometry(0.5, GH, 0.6), brickMat, M(GW / 2, GH / 2, gz))
    // 门楼顶
    batcher.add(gableRoofGeo(GW + 0.8, 1.5, 0.55), roofMat, M(0, GH, gz))
    // 两扇门
    for (const dx of [-0.72, 0.72]) {
      batcher.add(new THREE.BoxGeometry(1.4, 2.3, 0.09), woodMat, M(dx, 1.15, gz))
    }
    // 门环
    for (const dx of [-0.2, 0.2]) {
      const ring = new THREE.TorusGeometry(0.09, 0.018, 6, 10)
      batcher.add(ring, metalMat, M(dx, 1.35, gz + 0.07))
    }
    // 门槛
    batcher.add(new THREE.BoxGeometry(GW, 0.18, 0.3), stoneMat, M(0, 0.09, gz))
  }

  // ---- 影壁 ----
  {
    const z = 8.2
    batcher.add(new THREE.BoxGeometry(2.8, 2.3, 0.3), brickMat, M(0, 1.15, z))
    batcher.add(new THREE.BoxGeometry(3.1, 0.16, 0.5), brickMat, M(0, 2.38, z))
    // 影壁芯子（白灰）
    batcher.add(new THREE.BoxGeometry(2.1, 1.7, 0.04), plasterMat, M(0, 1.2, z + 0.17))
    colliders.push({ minX: -1.55, maxX: 1.55, minZ: z - 0.3, maxZ: z + 0.3 })
  }

  // ---- 枣树 ----
  {
    const tx = -7.6
    const tz = 5
    batcher.add(new THREE.CylinderGeometry(0.16, 0.28, 2.3, 7), woodMat, M(tx, 1.15, tz))
    const blobs: [number, number, number, number][] = [
      [0, 2.7, 0, 1.15],
      [0.7, 3.1, 0.35, 0.85],
      [-0.65, 3.0, -0.3, 0.9],
      [0.15, 3.55, -0.4, 0.7],
      [-0.3, 3.4, 0.6, 0.72],
    ]
    for (const [ox, oy, oz, r] of blobs) {
      batcher.add(new THREE.IcosahedronGeometry(r, 0), leafMat, M(tx + ox, oy, tz + oz))
    }
    // 几根伸出来的枝
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      batcher.add(
        new THREE.CylinderGeometry(0.04, 0.07, 1.4, 5),
        woodMat,
        new THREE.Matrix4()
          .makeRotationZ(Math.cos(a) * 0.5)
          .premultiply(new THREE.Matrix4().makeRotationX(Math.sin(a) * 0.5))
          .premultiply(M(tx + Math.cos(a) * 0.45, 2.5, tz + Math.sin(a) * 0.45)),
      )
    }
    colliders.push({ minX: tx - 0.4, maxX: tx + 0.4, minZ: tz - 0.4, maxZ: tz + 0.4 })
  }

  // ---- 压水井 ----
  {
    const px = 6.2
    const pz = 7.6
    // 水泥台
    batcher.add(new THREE.CylinderGeometry(0.75, 0.8, 0.22, 12), stoneMat, M(px, 0.11, pz))
    // 井管
    batcher.add(new THREE.CylinderGeometry(0.08, 0.09, 0.95, 8), metalMat, M(px, 0.68, pz))
    // 压杆
    batcher.add(
      new THREE.BoxGeometry(0.92, 0.06, 0.06),
      metalMat,
      new THREE.Matrix4().makeRotationZ(-0.32).premultiply(M(px + 0.3, 1.2, pz)),
    )
    // 出水口
    batcher.add(new THREE.BoxGeometry(0.1, 0.1, 0.35), metalMat, M(px - 0.35, 0.98, pz))
    // 水池
    batcher.add(new THREE.BoxGeometry(1.1, 0.35, 0.8), stoneMat, M(px - 1.0, 0.17, pz))
    colliders.push({ minX: px - 0.5, maxX: px + 0.6, minZ: pz - 0.5, maxZ: pz + 0.5 })
  }

  // ---- 水缸 ----
  {
    const gx = 4.4
    const gz = 5.4
    batcher.add(new THREE.CylinderGeometry(0.42, 0.34, 0.85, 12), darkMat, M(gx, 0.42, gz))
    batcher.add(new THREE.CylinderGeometry(0.44, 0.44, 0.06, 12), darkMat, M(gx, 0.85, gz))
    colliders.push({ minX: gx - 0.5, maxX: gx + 0.5, minZ: gz - 0.5, maxZ: gz + 0.5 })
  }

  // ---- 柴火垛 ----
  {
    const bx = -8.8
    const bz = 0.5
    for (let i = 0; i < 7; i++) {
      const y = 0.12 + i * 0.2
      const w = 2.2 - i * 0.13
      batcher.add(
        new THREE.BoxGeometry(w, 0.19, 0.85),
        woodMat,
        new THREE.Matrix4()
          .makeRotationY((i % 2 ? 1 : -1) * 0.04)
          .premultiply(M(bx, y, bz)),
      )
    }
    colliders.push({ minX: bx - 1.2, maxX: bx + 1.2, minZ: bz - 0.6, maxZ: bz + 0.6 })
  }

  // ---- 鸡窝 ----
  {
    const hx = 8.9
    const hz = 8.2
    batcher.add(new THREE.BoxGeometry(1.1, 0.9, 0.9), brickMat, M(hx, 0.45, hz))
    batcher.add(gableRoofGeo(1.3, 1.1, 0.28), roofMat, M(hx, 0.9, hz))
    colliders.push({ minX: hx - 0.7, maxX: hx + 0.7, minZ: hz - 0.6, maxZ: hz + 0.6 })
  }

  // ---- 石桌 + 两个石凳 ----
  {
    const sx = -3.4
    const sz = 2.2
    batcher.add(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 12), stoneMat, M(sx, 0.72, sz))
    batcher.add(new THREE.CylinderGeometry(0.16, 0.2, 0.7, 8), stoneMat, M(sx, 0.35, sz))
    batcher.add(new THREE.CylinderGeometry(0.18, 0.22, 0.42, 8), stoneMat, M(sx + 0.95, 0.21, sz))
    batcher.add(new THREE.CylinderGeometry(0.18, 0.22, 0.42, 8), stoneMat, M(sx - 0.95, 0.21, sz))
    colliders.push({ minX: sx - 0.6, maxX: sx + 0.6, minZ: sz - 0.6, maxZ: sz + 0.6 })
  }

  // ---- 晾衣绳 ----
  {
    const ax = -7.2
    const bx = -2.6
    const z = 8.6
    batcher.add(new THREE.CylinderGeometry(0.05, 0.06, 2.1, 6), woodMat, M(ax, 1.05, z))
    batcher.add(new THREE.CylinderGeometry(0.05, 0.06, 2.1, 6), woodMat, M(bx, 1.05, z))
    // 绳
    const rope = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ax, 2.0, z),
      new THREE.Vector3(bx, 1.95, z),
    ])
    const line = new THREE.Line(rope, new THREE.LineBasicMaterial({ color: 0xb8ae98 }))
    root.add(line)
    // 晾着的两件衣服
    batcher.add(new THREE.BoxGeometry(0.55, 0.7, 0.03), leafMat2, M(ax + 1.4, 1.55, z))
    batcher.add(new THREE.BoxGeometry(0.42, 0.55, 0.03), plasterMat, M(ax + 2.5, 1.6, z))
  }

  // ---- 院角的草（一簇几根，往外斜着长）----
  {
    const rand = mulberry(31)
    for (let i = 0; i < 38; i++) {
      const cx = (rand() - 0.5) * 19
      const cz = (rand() - 0.5) * 19
      const blades = 3 + Math.floor(rand() * 3)
      for (let b = 0; b < blades; b++) {
        const h = 0.13 + rand() * 0.24
        const ox = (rand() - 0.5) * 0.18
        const oz = (rand() - 0.5) * 0.18
        const tilt = 0.22 + rand() * 0.45
        const dir = rand() * Math.PI * 2
        const m = new THREE.Matrix4()
          .makeRotationZ(Math.cos(dir) * tilt)
          .premultiply(new THREE.Matrix4().makeRotationX(Math.sin(dir) * tilt))
          .premultiply(M(cx + ox, h / 2 - 0.01, cz + oz))
        batcher.add(new THREE.ConeGeometry(0.009, h, 3), leafMat, m)
      }
    }
  }

  // ---- 墙根的杂草带（真实院子里最会长草的地方）----
  {
    const rand = mulberry(93)
    const addWeed = (x: number, z: number) => {
      const blades = 3 + Math.floor(rand() * 4)
      for (let b = 0; b < blades; b++) {
        const h = 0.15 + rand() * 0.3
        const ox = (rand() - 0.5) * 0.24
        const oz = (rand() - 0.5) * 0.24
        const tilt = 0.14 + rand() * 0.5
        const dir = rand() * Math.PI * 2
        const m = new THREE.Matrix4()
          .makeRotationZ(Math.cos(dir) * tilt)
          .premultiply(new THREE.Matrix4().makeRotationX(Math.sin(dir) * tilt))
          .premultiply(M(x + ox, h / 2 - 0.01, z + oz))
        batcher.add(new THREE.ConeGeometry(0.01, h, 3), rand() > 0.5 ? leafMat : leafMat2, m)
      }
    }
    for (let x = -X + 0.7; x < X - 0.7; x += 1.2 + rand() * 0.9) addWeed(x, -Z + 0.45)
    for (let x = -X + 0.7; x < X - 0.7; x += 1.2 + rand() * 0.9) {
      if (Math.abs(x) > 2.3) addWeed(x, Z - 0.45)
    }
    for (let z = -Z + 0.7; z < Z - 0.7; z += 1.2 + rand() * 0.9) addWeed(X - 0.45, z)
    for (let z = -Z + 0.7; z < Z - 0.7; z += 1.2 + rand() * 0.9) addWeed(-X + 0.45, z)
  }

  // ---- 散落的碎石和土块 ----
  {
    const rand = mulberry(51)
    for (let i = 0; i < 26; i++) {
      const x = (rand() - 0.5) * 18
      const z = (rand() - 0.5) * 18
      const s = 0.05 + rand() * 0.11
      const g = new THREE.IcosahedronGeometry(s, 0)
      g.scale(1, 0.55, 1.25)
      batcher.add(
        g,
        rand() > 0.35 ? stoneMat : dirtMat,
        new THREE.Matrix4().makeRotationY(rand() * 3).premultiply(M(x, s * 0.45, z)),
      )
    }
  }

  batcher.build(root, true, true)

  return {
    root,
    colliders,
    bounds: { minX: -X + 0.45, maxX: X - 0.45, minZ: -Z + 0.45, maxZ: Z - 0.45 },
  }
}

function mulberry(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}
