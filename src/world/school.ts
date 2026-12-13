/**
 * 村小学。
 *
 * 坐标：x 向东，z 向南，y 向上。学校中心在 (72, -26)，占地 52×46，
 * 即 x 46…98、z -49…-3。校门在南墙正中，朝村里。
 *
 * 俯视（+Z 是南）：
 *
 *        ┌─────────── 校舍（三间教室，红砖瓦顶）───────────┐  z = -45…-36
 *        │  台阶                                             │
 *   单双杠│                   旗杆                     乒乓球台│  x = 54 / 88
 *        │                  操场（压实土）                   │
 *        │                                        厕所  ┌──┐ │  94, -8
 *        └─────────────── 校门（南） ───────────────┴──┘────┘  z = -3
 *
 * 全部几何按材质合批到一个 group 里，整所学校只有十几个 draw call。
 */
import * as THREE from 'three'
import { Batcher, M, gableRoofGeo } from './build'
import { getMaterials } from './materials'
import { VILLAGE } from './layout'

export interface SchoolCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** 绕 Z 轴旋转（把圆柱放平当横杆用） */
const RZ = (a: number) => new THREE.Matrix4().makeRotationZ(a)
/** 绕 Y 轴旋转 */
const RY = (a: number) => new THREE.Matrix4().makeRotationY(a)

/**
 * 盒子，但 UV 按真实尺寸重投影。
 * 理由和 wallGeo 一样：砖的尺度到处都是对的，44 米长的墙不会把砖拉成 4 米。
 */
function boxUV(w: number, h: number, d: number, uvPerMeter = 0.5): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const pos = g.attributes.position as THREE.BufferAttribute
  const nrm = g.attributes.normal as THREE.BufferAttribute
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nrm.getX(i))
    const ay = Math.abs(nrm.getY(i))
    const az = Math.abs(nrm.getZ(i))
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    if (ay >= ax && ay >= az) uv.setXY(i, px * uvPerMeter, pz * uvPerMeter)
    else if (ax >= az) uv.setXY(i, pz * uvPerMeter, py * uvPerMeter)
    else uv.setXY(i, px * uvPerMeter, py * uvPerMeter)
  }
  return g
}

/** 单面三角形（山墙、旗子）。法线朝 +Z，逆时针为正面 */
function triUV(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  uvPerMeter = 0.5,
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  const va = new THREE.Vector3(...a)
  const vb = new THREE.Vector3(...b)
  const vc = new THREE.Vector3(...c)
  const n = new THREE.Vector3()
    .subVectors(vb, va)
    .cross(new THREE.Vector3().subVectors(vc, va))
    .normalize()
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z], 3))
  g.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      [
        a[0] * uvPerMeter,
        a[1] * uvPerMeter,
        b[0] * uvPerMeter,
        b[1] * uvPerMeter,
        c[0] * uvPerMeter,
        c[1] * uvPerMeter,
      ],
      2,
    ),
  )
  return g
}

/** 一块压实的平地（操场、散水），UV 按米铺，y 抬高一点避免和地面 z-fighting */
function slabUV(w: number, d: number, uvPerMeter = 0.5): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d)
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * w * uvPerMeter, uv.getY(i) * d * uvPerMeter)
  }
  return g
}

export function buildSchool(): { group: THREE.Group; colliders: SchoolCollider[] } {
  const group = new THREE.Group()
  group.name = 'school'

  const b = new Batcher()
  const colliders: SchoolCollider[] = []

  const MAT = getMaterials()
  const brick = MAT.brick
  const roof = MAT.roof
  const wood = MAT.wood
  const plaster = MAT.plaster
  const stone = MAT.stone
  const dark = MAT.dark
  const metal = MAT.metal
  const glass = MAT.glass
  const leaf = MAT.leaf
  const leaf2 = MAT.leaf2
  const path = MAT.path

  /** 带正确 UV 的盒子 */
  const bx = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, uv = 0.5) =>
    b.add(boxUV(w, h, d, uv), mat, M(x, y, z))

  // ---- 学校范围 ----
  const S = VILLAGE.school
  const X0 = S.x - S.w / 2 // 46 西
  const X1 = S.x + S.w / 2 // 98 东
  const Z0 = S.z - S.d / 2 // -49 北
  const Z1 = S.z + S.d / 2 // -3  南

  // ================================================================
  // 1. 围墙：砖砌，高 2.0，厚 0.3，南墙中间开校门洞
  // ================================================================
  const WALL_H = 2.0
  const WALL_T = 0.3
  const GATE_W = 3.2
  const gateL = S.x - GATE_W / 2 // 70.4
  const gateR = S.x + GATE_W / 2 // 73.6

  {
    // 北墙
    bx(S.w, WALL_H, WALL_T, brick, S.x, WALL_H / 2, Z0)
    // 西墙、东墙
    bx(WALL_T, WALL_H, S.d, brick, X0, WALL_H / 2, S.z)
    bx(WALL_T, WALL_H, S.d, brick, X1, WALL_H / 2, S.z)

    // 南墙两段
    const segW = gateL - X0 // 24.4
    bx(segW, WALL_H, WALL_T, brick, (X0 + gateL) / 2, WALL_H / 2, Z1)
    bx(segW, WALL_H, WALL_T, brick, (gateR + X1) / 2, WALL_H / 2, Z1)

    // 压顶：一道稍微出挑的砖檐，远景里就是靠这道线认出是院墙
    const capH = 0.1
    const capY = WALL_H + capH / 2
    bx(S.w + 0.12, capH, WALL_T + 0.14, brick, S.x, capY, Z0)
    bx(WALL_T + 0.14, capH, S.d + 0.12, brick, X0, capY, S.z)
    bx(WALL_T + 0.14, capH, S.d + 0.12, brick, X1, capY, S.z)
    bx(segW, capH, WALL_T + 0.14, brick, (X0 + gateL) / 2, capY, Z1)
    bx(segW, capH, WALL_T + 0.14, brick, (gateR + X1) / 2, capY, Z1)

    // 墙上的白灰标语带（不写字，只留一条白）
    bx(segW - 1.2, 0.42, 0.04, plaster, (X0 + gateL) / 2, 1.35, Z1 + WALL_T / 2 + 0.01)
    bx(segW - 1.2, 0.42, 0.04, plaster, (gateR + X1) / 2, 1.35, Z1 + WALL_T / 2 + 0.01)

    // 碰撞：四条边（南墙因为门洞拆成两段）
    colliders.push({ minX: X0 - 0.15, maxX: X1 + 0.15, minZ: Z0 - 0.15, maxZ: Z0 + 0.15 })
    colliders.push({ minX: X0 - 0.15, maxX: X0 + 0.15, minZ: Z0, maxZ: Z1 })
    colliders.push({ minX: X1 - 0.15, maxX: X1 + 0.15, minZ: Z0, maxZ: Z1 })
    colliders.push({ minX: X0, maxX: gateL + 0.3, minZ: Z1 - 0.15, maxZ: Z1 + 0.15 })
    colliders.push({ minX: gateR - 0.3, maxX: X1, minZ: Z1 - 0.15, maxZ: Z1 + 0.15 })
  }

  // ================================================================
  // 2. 校门：两根砖门垛 + 横梁 + 校牌 + 两扇铁栅栏门
  // ================================================================
  {
    // 门垛和南墙中线对齐，稍微往北压 0.15，出挑的压顶才不会探出学校范围
    const GZ = Z1 - 0.15
    const PILLAR_H = 2.6
    for (const px of [gateL, gateR]) {
      bx(0.6, PILLAR_H, 0.6, brick, px, PILLAR_H / 2, GZ)
      // 垛顶压石
      bx(0.78, 0.12, 0.78, stone, px, PILLAR_H + 0.06, GZ)
    }

    // 横梁（跨在两垛之间）
    bx(4.0, 0.36, 0.46, brick, S.x, PILLAR_H + 0.18, GZ)
    // 梁上一道小瓦檐
    bx(4.3, 0.1, 0.64, roof, S.x, PILLAR_H + 0.41, GZ)

    // 校牌：深色底板 + 白灰牌子（不写字）
    bx(2.06, 0.54, 0.05, dark, S.x, PILLAR_H + 0.18, GZ + 0.245)
    bx(1.9, 0.42, 0.06, plaster, S.x, PILLAR_H + 0.18, GZ + 0.28)

    // 两扇铁栅栏门（关着）
    const leafHalf = 0.64
    for (const leafCx of [S.x - 0.66, S.x + 0.66]) {
      // 上下横档
      bx(1.28, 0.07, 0.06, metal, leafCx, 0.16, GZ)
      bx(1.28, 0.07, 0.06, metal, leafCx, 1.9, GZ)
      // 门边框立柱
      for (const ex of [-1, 1]) {
        b.cyl(0.035, 0.035, 1.9, 6, metal, leafCx + ex * (leafHalf - 0.03), 0.97, GZ)
      }
      // 竖栅条
      for (let i = 0; i < 7; i++) {
        const t = -leafHalf + 0.14 + (i * (2 * leafHalf - 0.28)) / 6
        b.cyl(0.022, 0.022, 1.86, 6, metal, leafCx + t, 0.97, GZ)
      }
    }
    // 门槛（水泥条）
    bx(GATE_W, 0.12, 0.42, stone, S.x, 0.06, GZ)
  }

  // ================================================================
  // 3. 校舍：一排平房，三间教室，红砖墙 + 双坡瓦顶
  // ================================================================
  const BX0 = 50
  const BX1 = 94
  const BZ0 = -45
  const BZ1 = -36
  const BW = BX1 - BX0 // 44
  const BD = BZ1 - BZ0 // 9（进深）
  const EAVE = 3.4
  const ROOF_H = 1.9
  const BCX = (BX0 + BX1) / 2 // 72
  const BCZ = (BZ0 + BZ1) / 2 // -40.5
  const T = 0.3 // 墙厚

  {
    // 四面墙（用盒子，里外都能看见；UV 已按米重投影）
    bx(BW, EAVE, T, brick, BCX, EAVE / 2, BZ1 - T / 2) // 南（正面）
    bx(BW, EAVE, T, brick, BCX, EAVE / 2, BZ0 + T / 2) // 北
    bx(T, EAVE, BD - T * 2, brick, BX0 + T / 2, EAVE / 2, BCZ) // 西
    bx(T, EAVE, BD - T * 2, brick, BX1 - T / 2, EAVE / 2, BCZ) // 东

    // 屋顶：脊沿 X。宽度略窄于房子，好让砖山墙露出来（硬山顶的做法）
    b.add(gableRoofGeo(BW - 0.2, BD + 1.2, ROOF_H), roof, M(BCX, EAVE, BCZ))
    // 屋脊
    bx(BW - 0.4, 0.16, 0.3, roof, BCX, EAVE + ROOF_H - 0.02, BCZ)
    // 前后檐口封板：既挡住屋顶背面，又在墙面上留一道影
    bx(BW + 0.1, 0.16, 0.34, roof, BCX, EAVE - 0.06, BZ1 + 0.45)
    bx(BW + 0.1, 0.16, 0.34, roof, BCX, EAVE - 0.06, BZ0 - 0.45)

    // 两端的砖山墙（三角形）
    const halfD = BD / 2
    b.add(
      triUV([-halfD, 0, 0], [halfD, 0, 0], [0, ROOF_H, 0]),
      brick,
      RY(-Math.PI / 2).premultiply(M(BX0 - 0.01, EAVE, BCZ)),
    )
    b.add(
      triUV([-halfD, 0, 0], [halfD, 0, 0], [0, ROOF_H, 0]),
      brick,
      RY(Math.PI / 2).premultiply(M(BX1 + 0.01, EAVE, BCZ)),
    )

    // 墙裙：白灰，高 0.9。远景里最显眼的就是这道白线
    bx(BW, 0.9, 0.05, plaster, BCX, 0.45, BZ1 - 0.005)
    bx(0.05, 0.9, BD - 0.04, plaster, BX0 - 0.005, 0.45, BCZ)
    bx(0.05, 0.9, BD - 0.04, plaster, BX1 + 0.005, 0.45, BCZ)

    // 房前的散水 / 台阶
    bx(BW + 0.4, 0.14, 0.7, stone, BCX, 0.07, BZ1 + 0.35)

    // 烟囱
    bx(0.55, 2.2, 0.55, brick, 78, 4.3, BCZ)
    bx(0.75, 0.1, 0.75, stone, 78, 5.45, BCZ)

    // ---- 三间教室：每间一门两窗 ----
    const faceZ = BZ1 // 南墙面
    const roomW = BW / 3
    for (let r = 0; r < 3; r++) {
      const cx = BX0 + roomW * (r + 0.5)

      // 门（1.0 × 2.0）
      bx(1.0, 2.0, 0.06, wood, cx, 1.0, faceZ + 0.03)
      // 门框：两根立框 + 上槛
      bx(0.09, 2.1, 0.12, dark, cx - 0.545, 1.05, faceZ + 0.06)
      bx(0.09, 2.1, 0.12, dark, cx + 0.545, 1.05, faceZ + 0.06)
      bx(1.18, 0.09, 0.12, dark, cx, 2.045, faceZ + 0.06)
      // 门槛石
      bx(1.3, 0.1, 0.44, stone, cx, 0.05, faceZ + 0.14)

      // 两扇窗（1.6 × 1.3）
      for (const wx of [cx - 3.4, cx + 3.4]) {
        const cy = 1.55
        // 玻璃：贴着墙面，带反光（glass 材质 envMapIntensity 高）
        bx(1.44, 1.14, 0.03, glass, wx, cy, faceZ + 0.015)
        // 木窗框：四条边框
        bx(1.6, 0.08, 0.12, wood, wx, cy + 0.61, faceZ + 0.06)
        bx(1.6, 0.08, 0.12, wood, wx, cy - 0.61, faceZ + 0.06)
        bx(0.08, 1.3, 0.12, wood, wx - 0.76, cy, faceZ + 0.06)
        bx(0.08, 1.3, 0.12, wood, wx + 0.76, cy, faceZ + 0.06)
        // 一根竖棂
        bx(0.05, 1.14, 0.08, wood, wx, cy, faceZ + 0.05)
        // 窗台
        bx(1.9, 0.08, 0.24, stone, wx, cy - 0.7, faceZ + 0.08)
      }
    }

    // 碰撞：整栋校舍一个盒子
    colliders.push({ minX: BX0 - 0.3, maxX: BX1 + 0.3, minZ: BZ0 - 0.3, maxZ: BZ1 + 0.5 })
  }

  // ================================================================
  // 4. 操场：压实土 + 旗杆
  // ================================================================
  {
    // 操场（稍微抬高 1.2 公分，避免和地面打架）
    b.add(slabUV(46, 28), path, new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(M(72, 0.012, -20)))

    // 从校门到旗杆的一条窄砖路，让中轴线立起来
    b.add(
      slabUV(2.4, 12, 0.6),
      path,
      new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(M(72, 0.018, -11)),
    )

    // 旗杆底座：方形石台
    bx(1.4, 0.1, 1.4, stone, 72, 0.05, -20)
    bx(1.0, 0.3, 1.0, stone, 72, 0.2, -20)
    // 旗杆
    b.cyl(0.055, 0.075, 8, 8, wood, 72, 4.15, -20)
    // 杆头
    b.add(new THREE.IcosahedronGeometry(0.09, 0), metal, M(72, 8.18, -20))

    // 红旗：两块三角形薄片（正反各一片，免得单面渲染看不见）
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xb83b2e, roughness: 0.9 })
    const fy = 7.2
    b.add(triUV([0.05, 0.4, 0], [0.05, -0.4, 0], [1.25, 0, 0]), flagMat, M(72, fy, -20.008))
    b.add(triUV([1.25, 0, 0], [0.05, -0.4, 0], [0.05, 0.4, 0]), flagMat, M(72, fy, -19.992))
  }

  // ================================================================
  // 5. 两个水泥乒乓球台（操场东侧）
  // ================================================================
  {
    const tx = 88
    for (const tz of [-22, -16]) {
      // 台面：2.45 × 1.3，上表面 0.75 高
      bx(1.3, 0.1, 2.45, stone, tx, 0.7, tz)
      // 四条腿
      for (const ox of [-0.5, 0.5]) {
        for (const oz of [-1.05, 1.05]) {
          bx(0.13, 0.65, 0.13, stone, tx + ox, 0.325, tz + oz)
        }
      }
      // 中间一道砖当球网（农村学校就是这样）
      bx(1.3, 0.17, 0.14, brick, tx, 0.835, tz)
      bx(0.14, 0.05, 0.18, brick, tx - 0.58, 0.775, tz)
      bx(0.14, 0.05, 0.18, brick, tx + 0.58, 0.775, tz)

      // 台面上一副木板球拍：两个扁圆 + 短柄
      const paddles: [number, number][] = [
        [tx - 0.32, tz - 0.6],
        [tx + 0.3, tz + 0.55],
      ]
      for (const [px, pz] of paddles) {
        b.cyl(0.075, 0.075, 0.014, 12, wood, px, 0.757, pz)
        bx(0.05, 0.014, 0.16, wood, px, 0.757, pz + 0.14)
      }
    }
  }

  // ================================================================
  // 6. 单双杠（操场西侧）
  // ================================================================
  {
    const gx = 54
    // 高杠：两根立柱 + 一根横杆，高 1.8
    const high = { z: -20, h: 1.8, span: 0.85 }
    for (const ox of [-high.span, high.span]) {
      b.cyl(0.05, 0.05, high.h, 8, metal, gx + ox, high.h / 2, high.z)
      bx(0.26, 0.18, 0.26, stone, gx + ox, 0.09, high.z)
    }
    b.add(
      new THREE.CylinderGeometry(0.045, 0.045, high.span * 2 + 0.1, 8),
      metal,
      RZ(Math.PI / 2).premultiply(M(gx, high.h, high.z)),
    )

    // 矮杠：高 1.2
    const low = { z: -15.2, h: 1.2, span: 0.8 }
    for (const ox of [-low.span, low.span]) {
      b.cyl(0.045, 0.045, low.h, 8, metal, gx + ox, low.h / 2, low.z)
      bx(0.24, 0.16, 0.24, stone, gx + ox, 0.08, low.z)
    }
    b.add(
      new THREE.CylinderGeometry(0.04, 0.04, low.span * 2 + 0.1, 8),
      metal,
      RZ(Math.PI / 2).premultiply(M(gx, low.h, low.z)),
    )
  }

  // ================================================================
  // 7. 厕所（东南角）：4×3 小砖房，平顶，一个门洞
  // ================================================================
  {
    const tcx = 94
    const tcz = -8
    const TW = 4
    const TD = 3
    const TH = 2.2
    const tT = 0.2
    const wx = tcx - TW / 2 // 92 西墙面（门开在这边）
    const ex = tcx + TW / 2 // 96
    const nz = tcz - TD / 2 // -9.5
    const sz = tcz + TD / 2 // -6.5

    bx(TW, TH, tT, brick, tcx, TH / 2, nz + tT / 2) // 北
    bx(TW, TH, tT, brick, tcx, TH / 2, sz - tT / 2) // 南
    bx(tT, TH, TD - tT * 2, brick, ex - tT / 2, TH / 2, tcz) // 东
    // 西墙：中间留 1.0 宽的门洞
    const segD = (TD - tT * 2 - 1.0) / 2 // 0.8
    bx(tT, TH, segD, brick, wx + tT / 2, TH / 2, nz + tT + segD / 2)
    bx(tT, TH, segD, brick, wx + tT / 2, TH / 2, sz - tT - segD / 2)
    // 门洞上方的过梁
    bx(tT, TH - 2.0, 1.0, brick, wx + tT / 2, 2.0 + (TH - 2.0) / 2, tcz)
    // 平顶（水泥板）
    bx(TW + 0.5, 0.18, TD + 0.5, stone, tcx, TH + 0.09, tcz)
    // 洞里垫一块深色，免得看进去是个空洞
    bx(0.05, 1.95, 1.0, dark, ex - 0.35, 1.0, tcz)

    // 门口的水泥池子
    bx(1.0, 0.45, 0.75, stone, 91.0, 0.225, tcz)
    bx(0.84, 0.04, 0.6, dark, 91.0, 0.46, tcz)

    // 碰撞：把池子一起圈进去
    colliders.push({ minX: 90.4, maxX: ex + 0.1, minZ: nz - 0.1, maxZ: sz + 0.1 })
  }

  // ================================================================
  // 8. 杨树：树干 + 三个球冠
  // ================================================================
  {
    const trees: [number, number][] = [
      [50.6, -32.6],
      [93.2, -32.6],
      [49.9, -11.0],
      [93.4, -15.0],
    ]
    for (const [x, z] of trees) {
      b.cyl(0.12, 0.2, 4.6, 7, wood, x, 2.3, z)
      const crowns: [number, number, number, number][] = [
        [0, 5.1, 0, 0.95],
        [0.22, 5.95, 0.1, 0.8],
        [-0.14, 6.7, -0.08, 0.6],
      ]
      crowns.forEach(([ox, oy, oz, r], i) => {
        b.add(new THREE.IcosahedronGeometry(r, 0), i % 2 ? leaf2 : leaf, M(x + ox, oy, z + oz))
      })
    }
  }

  b.build(group, true, true)

  return { group, colliders }
}
