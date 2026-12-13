/**
 * 场景构建工具：几何合批 + 常用形状。
 *
 * 整个场景（院子、道具、植被、动物）都用同一套 Batcher，
 * 目标是把成千上万个零件压到几十个 draw call 以内。
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** 平移矩阵 */
export const M = (x: number, y: number, z: number) =>
  new THREE.Matrix4().makeTranslation(x, y, z)

/** 绕 Y 轴旋转矩阵 */
export const RY = (a: number) => new THREE.Matrix4().makeRotationY(a)

/** 组合：先旋转再平移 */
export const TR = (x: number, y: number, z: number, ry = 0) =>
  M(x, y, z).multiply(RY(ry))

export class Batcher {
  private groups = new Map<THREE.Material, THREE.BufferGeometry[]>()

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix?: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo
    if (matrix) g.applyMatrix4(matrix)
    const list = this.groups.get(mat)
    if (list) list.push(g)
    else this.groups.set(mat, [g])
  }

  /** 便捷：盒子 */
  box(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    ry = 0,
  ) {
    this.add(new THREE.BoxGeometry(w, h, d), mat, TR(x, y, z, ry))
  }

  /** 便捷：圆柱 */
  cyl(
    rTop: number,
    rBottom: number,
    h: number,
    seg: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) {
    this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat, M(x, y, z))
  }

  build(parent: THREE.Object3D, castShadow = true, receiveShadow = true) {
    const meshes: THREE.Mesh[] = []
    for (const [mat, geos] of this.groups) {
      if (!geos.length) continue
      const merged = mergeGeometries(geos, false)
      if (!merged) continue
      merged.computeBoundingSphere()
      const mesh = new THREE.Mesh(merged, mat)
      mesh.castShadow = castShadow
      mesh.receiveShadow = receiveShadow
      parent.add(mesh)
      meshes.push(mesh)
    }
    this.groups.clear()
    return meshes
  }
}

/** 一块墙。UV 按真实尺寸缩放，保证砖的尺度到处都是对的 */
export function wallGeo(w: number, h: number, uvPerMeter = 0.5): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h)
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * w * uvPerMeter, uv.getY(i) * h * uvPerMeter)
  }
  return g
}

/** 双坡屋顶：屋脊沿 X 方向 */
export function gableRoofGeo(
  w: number,
  d: number,
  h: number,
  uvPerMeter = 0.5,
): THREE.BufferGeometry {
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
    uvs.push(
      a[0] * uvPerMeter,
      a[2] * uvPerMeter,
      b[0] * uvPerMeter,
      b[2] * uvPerMeter,
      c[0] * uvPerMeter,
      c[2] * uvPerMeter,
    )
    const va = new THREE.Vector3(...a)
    const vb = new THREE.Vector3(...b)
    const vc = new THREE.Vector3(...c)
    const n = new THREE.Vector3()
      .subVectors(vb, va)
      .cross(new THREE.Vector3().subVectors(vc, va))
      .normalize()
    nrm.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z)
  }

  tri([-hw, 0, hd], [hw, 0, hd], [hw, h, 0])
  tri([-hw, 0, hd], [hw, h, 0], [-hw, h, 0])
  tri([hw, 0, -hd], [-hw, 0, -hd], [-hw, h, 0])
  tri([hw, 0, -hd], [-hw, h, 0], [hw, h, 0])
  tri([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, 0])
  tri([hw, 0, hd], [hw, 0, -hd], [hw, h, 0])

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  return g
}
