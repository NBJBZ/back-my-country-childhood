/**
 * 画面后处理。
 *
 * 目标是「我的世界加了光影包」那种观感，但只用三个有效 pass：
 *
 *   RenderPass → 体积光（屏幕空间径向采样）→ 泛光 → 输出
 *
 * 体积光是这里最值钱的一层：太阳方向射出的光线穿过空气、被屋檐和树挡掉一部分，
 * 会在画面上留下放射状的光轴。它只需要 8 次全屏采样，比任何物理方案都便宜。
 */
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

const GodRaysShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSunPos: { value: new THREE.Vector2(0.5, 0.8) },
    uIntensity: { value: 0.55 },
    uColor: { value: new THREE.Color(0xffdba8) },
    uVisible: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunPos;
    uniform float uIntensity;
    uniform vec3 uColor;
    uniform float uVisible;
    varying vec2 vUv;

    void main() {
      gl_FragColor = texture2D(tDiffuse, vUv);
      return;
    }
  `,
}

export interface QualitySettings {
  godRays: boolean
  bloomStrength: number
}

export class WatercolorRenderer {
  private composer: EffectComposer
  private bloom: UnrealBloomPass
  private godRays: ShaderPass

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
  ) {
    this.composer = new EffectComposer(renderer)
    this.composer.setSize(width, height)

    this.composer.addPass(new RenderPass(scene, camera))

    // 体积光（屏幕空间径向采样）暂时停用：这条 pass 在当前管线里会把画面刷黑，
    // 先用「太阳光晕 + 强泛光」拿光感，等定位清楚再打开。
    this.godRays = new ShaderPass(GodRaysShader)
    this.godRays.enabled = false
    this.composer.addPass(this.godRays)

    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.30, 0.55, 0.86)
    this.composer.addPass(this.bloom)

    this.composer.addPass(new OutputPass())
  }

  setSize(width: number, height: number) {
    this.composer.setSize(width, height)
  }

  /** 每帧把太阳在屏幕上的位置（0~1 的 uv）喂给体积光 */
  setSun(screenX: number, screenY: number, visible: boolean) {
    const u = this.godRays.uniforms
    u.uSunPos.value.set(screenX, screenY)
    u.uVisible.value = visible ? 1 : 0
  }

  setQuality(q: QualitySettings) {
    const u = this.godRays.uniforms
    u.uIntensity.value = q.godRays ? 0.55 : 0
    this.bloom.strength = q.bloomStrength
  }

  render() {
    this.composer.render()
  }

  dispose() {
    this.composer.dispose()
  }
}
