/**
 * 统一材质库。
 *
 * 整个场景共用这一套材质，好处有两个：
 *   1. 显存和贴图只加载一份
 *   2. 同材质的几何可以合批，draw call 压得住
 *
 * 另外提供一个「带风摆」的材质工厂：树叶、草、爬藤都会用它在顶点着色器里摇，
 * 不需要骨骼，也不占 CPU——这是给场景加「生机」最便宜的办法。
 */
import * as THREE from 'three'
import {
  makeBrickMaps,
  makeDirtMaps,
  makeRoofMaps,
  makeWoodMaps,
  makePlasterMaps,
} from './textures'

/** 全局共用的时间 uniform，每帧更新一次，所有风摆材质共享 */
export const timeUniform: { value: number } = { value: 0 }

export interface MaterialLib {
  brick: THREE.MeshStandardMaterial
  dirt: THREE.MeshStandardMaterial
  roof: THREE.MeshStandardMaterial
  wood: THREE.MeshStandardMaterial
  plaster: THREE.MeshStandardMaterial
  path: THREE.MeshStandardMaterial
  stone: THREE.MeshStandardMaterial
  dark: THREE.MeshStandardMaterial
  metal: THREE.MeshStandardMaterial
  glass: THREE.MeshStandardMaterial
  leaf: THREE.MeshStandardMaterial
  leaf2: THREE.MeshStandardMaterial
  flower: THREE.MeshStandardMaterial
  flowerYellow: THREE.MeshStandardMaterial
  terracotta: THREE.MeshStandardMaterial
  fabric: THREE.MeshStandardMaterial
  fabricBlue: THREE.MeshStandardMaterial
  straw: THREE.MeshStandardMaterial
  strawLight: THREE.MeshStandardMaterial
  chickenWhite: THREE.MeshStandardMaterial
  chickenBrown: THREE.MeshStandardMaterial
  fur: THREE.MeshStandardMaterial
  furGray: THREE.MeshStandardMaterial
  beak: THREE.MeshStandardMaterial
  brickMaps: ReturnType<typeof makeBrickMaps>
}

let cached: MaterialLib | null = null

export function getMaterials(): MaterialLib {
  if (cached) return cached

  const brickMaps = makeBrickMaps()
  const dirtMaps = makeDirtMaps()
  const roofMaps = makeRoofMaps()
  const woodMaps = makeWoodMaps()
  const plasterMaps = makePlasterMaps()

  const surface = (
    maps: ReturnType<typeof makeBrickMaps>,
    roughness: number,
    normalStrength: number,
    color = 0xffffff,
  ) =>
    new THREE.MeshStandardMaterial({
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(normalStrength, normalStrength),
      roughness,
      metalness: 0,
      color,
    })

  const flat = (color: number, roughness: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })

  cached = {
    brickMaps,
    brick: surface(brickMaps, 0.92, 0.9),
    dirt: surface(dirtMaps, 1.0, 0.45),
    roof: surface(roofMaps, 0.86, 1.0),
    wood: surface(woodMaps, 0.78, 0.75),
    plaster: surface(plasterMaps, 0.95, 0.4),
    path: surface(brickMaps, 0.97, 0.5, 0xa89888),

    stone: flat(0xa8a094, 0.9),
    dark: flat(0x332b22, 0.85),
    metal: flat(0x7c807a, 0.55, 0.65),
    glass: new THREE.MeshStandardMaterial({
      color: 0x3a4750,
      roughness: 0.12,
      metalness: 0.25,
      envMapIntensity: 2.0,
    }),

    leaf: flat(0x6f8a42, 0.95),
    leaf2: flat(0x82994c, 0.95),
    flower: flat(0xe8e0d0, 0.9),
    flowerYellow: flat(0xe8c14a, 0.85),

    terracotta: flat(0x9c5a3e, 0.88),
    fabric: flat(0xded4c2, 0.97),
    fabricBlue: flat(0x5d7a92, 0.97),
    straw: flat(0xb99b5c, 0.98),
    strawLight: flat(0xcdb47a, 0.98),

    chickenWhite: flat(0xe6ded0, 0.95),
    chickenBrown: flat(0x9a6a44, 0.95),
    fur: flat(0xb08858, 0.98),
    furGray: flat(0x8d8b86, 0.98),
    beak: flat(0xd9a03c, 0.8),
  }
  return cached
}

/**
 * 给一个材质注入「风吹摆动」。
 *
 * 摆动量随高度增加（根部不动，梢上摇得厉害），所以看起来像植物而不是像旗子。
 * 用的是 onBeforeCompile 注入，不写新 shader，也不增加 pass。
 */
export function makeSway(
  base: THREE.MeshStandardMaterial,
  amount = 0.06,
  speed = 1.5,
  heightRef = 1,
): THREE.MeshStandardMaterial {
  const mat = base.clone()
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform
    shader.uniforms.uSwayAmount = { value: amount }
    shader.uniforms.uSwaySpeed = { value: speed }
    shader.uniforms.uSwayHeight = { value: heightRef }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uSwayAmount;
        uniform float uSwaySpeed;
        uniform float uSwayHeight;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float h = clamp(position.y / uSwayHeight, 0.0, 1.0);
          float phase = uTime * uSwaySpeed + position.x * 1.9 + position.z * 1.4;
          float s = sin(phase) * 0.6 + sin(phase * 2.3) * 0.4;
          transformed.x += s * uSwayAmount * h * h;
          transformed.z += cos(phase * 0.8) * uSwayAmount * 0.35 * h * h;
        }`,
      )
  }
  mat.customProgramCacheKey = () => `sway_${amount}_${speed}_${heightRef}`
  return mat
}
