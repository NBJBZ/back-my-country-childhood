/**
 * 村庄地面：大地面 + 主街 + 巷子 + 田。
 *
 * 这一层故意做得很薄：一张带 UV 放大的平面 + 几条路。
 * 细节（房子、树、庄稼）由 village/school/landmarks 各自负责，
 * 地面只保证「走在上面不空」。
 */
import * as THREE from 'three'
import { getMaterials } from './materials'
import { VILLAGE } from './layout'

function strip(w: number, d: number, mat: THREE.Material, y: number, x: number, z: number) {
  const geo = new THREE.PlaneGeometry(w, d)
  geo.rotateX(-Math.PI / 2)
  const uv = geo.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * (w / 3), uv.getY(i) * (d / 3))
  }
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  mesh.receiveShadow = true
  return mesh
}

export function buildGround(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'ground'
  const MAT = getMaterials()

  // ---- 大地面 ----
  const groundGeo = new THREE.PlaneGeometry(460, 460, 1, 1)
  groundGeo.rotateX(-Math.PI / 2)
  const uv = groundGeo.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 46, uv.getY(i) * 46)
  }
  const ground = new THREE.Mesh(groundGeo, MAT.dirt)
  ground.position.y = -0.03
  ground.receiveShadow = true
  g.add(ground)

  // ---- 主街：从院门口一直到村口 ----
  const { mainRoad } = VILLAGE
  g.add(
    strip(
      mainRoad.width,
      mainRoad.zEnd - mainRoad.zStart,
      MAT.path,
      0.004,
      mainRoad.x,
      (mainRoad.zStart + mainRoad.zEnd) / 2,
    ),
  )

  // ---- 东西巷子 ----
  for (const z of VILLAGE.lanes) {
    // 南边那条巷子到水坑边就断了，不然会横穿水面
    const isSouth = z > 40
    g.add(strip(isSouth ? 106 : 132, 3, MAT.path, 0.005, isSouth ? 13 : 0, z))
  }

  // ---- 田：先只用颜色区分，季节系统进来之后再换作物 ----
  const wheatMat = new THREE.MeshStandardMaterial({
    color: 0xa9a05e,
    roughness: 1,
    metalness: 0,
  })
  const cornMat = new THREE.MeshStandardMaterial({
    color: 0x7e8f4a,
    roughness: 1,
    metalness: 0,
  })

  for (const f of VILLAGE.fields) {
    const mat = f.crop === 'wheat' ? wheatMat : cornMat
    const field = strip(f.w, f.d, mat, 0.002, f.x, f.z)
    g.add(field)

    // 田垄：几道深色的线，远看有纹理
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x8a7a4e, roughness: 1 })
    const count = Math.floor(f.d / 4)
    for (let i = 0; i < count; i++) {
      const z = f.z - f.d / 2 + 2 + i * 4
      g.add(strip(f.w, 0.35, ridgeMat, 0.006, f.x, z))
    }
  }

  // ---- 村北的杨树林：一片暗色地面 ----
  const grove = VILLAGE.grove
  const groveMat = new THREE.MeshStandardMaterial({ color: 0x6b6a4a, roughness: 1 })
  g.add(strip(grove.w, grove.d, groveMat, 0.003, grove.x, grove.z))

  // 换季时田和树林的颜色要跟着变，把材质暴露给主循环
  g.userData.mats = { wheat: wheatMat, corn: cornMat, grove: groveMat }

  return g
}
