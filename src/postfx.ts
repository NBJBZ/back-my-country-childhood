/**
 * 画面后处理（治愈写实版）。
 *
 * 上一版是一堆「让画面变旧」的效果叠在一起：水彩扰动、胶片颗粒、色差、纸纹。
 * 叠多了就变成像素游戏。这一版把它们全删了，只留三件事：
 *
 *   1. 柔和泛光（UnrealBloom）—— 阳光打在墙上、天上云边的那层毛茸茸的光
 *   2. 中性色调映射（ACES 的温和版本）—— 高光不会死白，暗部不会死黑
 *   3. 正确的色彩空间输出
 *
 * 暗角交给 CSS，不占 GPU。
 */
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

export interface BloomOptions {
  strength?: number
  radius?: number
  threshold?: number
}

export class WatercolorRenderer {
  private composer: EffectComposer
  private bloom: UnrealBloomPass

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    opts: BloomOptions = {},
  ) {
    this.composer = new EffectComposer(renderer)
    this.composer.setSize(width, height)

    const renderPass = new RenderPass(scene, camera)
    this.composer.addPass(renderPass)

    // 只有很亮的地方才泛光：天空、被阳光直射的墙面、水面高光
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      opts.strength ?? 0.26,
      opts.radius ?? 0.62,
      opts.threshold ?? 0.86,
    )
    this.composer.addPass(this.bloom)

    this.composer.addPass(new OutputPass())
  }

  setSize(width: number, height: number) {
    this.composer.setSize(width, height)
  }

  setBloom(strength: number) {
    this.bloom.strength = strength
  }

  render(_renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, _time: number) {
    this.composer.render()
    void scene
    void camera
    void _time
  }

  dispose() {
    this.composer.dispose()
  }
}
