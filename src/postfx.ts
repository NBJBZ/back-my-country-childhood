/**
 * 水彩怀旧后处理。
 *
 * 做法：先把场景渲染到一张 sRGB 编码的 target，再用一个全屏 pass 在 sRGB 空间
 * 做全部处理。所有效果合成在**一个 pass** 里，不是四个——省下来的时间刚好够
 * 集显跑满 60 帧。
 *
 * 这个 pass 里依次做：
 *   1. 水彩边缘扰动（低频噪声让采样位置轻微漂移，像颜料在纸上晕开）
 *   2. 极轻微色差（廉价镜头的色散）
 *   3. 色彩分级：暖黄、降饱和、提亮暗部、压高光
 *   4. 纸纹与胶片颗粒
 *   5. 暗角
 */
import * as THREE from 'three'

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tDiffuse;
uniform vec2 uResolution;
uniform float uTime;
uniform float uVignette;
uniform float uGrain;
uniform float uAberration;
uniform float uWobble;
uniform float uWarmth;

varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec2 uv = vUv;
  vec2 px = 1.0 / uResolution;
  vec2 dir = uv - 0.5;

  // 1. 水彩边缘：低频噪声让采样位置轻微漂移
  float n1 = vnoise(uv * 5.0 + uTime * 0.013);
  float n2 = vnoise(uv * 13.0 - uTime * 0.017);
  vec2 wobble = (vec2(n1, n2) - 0.5) * uWobble * px * 3.5;

  // 2. 色差：越靠边越明显，1 像素左右，只为一点廉价镜头的味道
  float ab = uAberration * px.x * smoothstep(0.30, 1.0, length(dir));
  vec4 mid = texture2D(tDiffuse, uv + wobble);
  float r = texture2D(tDiffuse, uv + wobble + dir * ab).r;
  float b = texture2D(tDiffuse, uv + wobble - dir * ab).b;
  vec3 col = vec3(r, mid.g, b);

  // 3. 色彩分级：让它像一张放久了的老照片
  float luma = dot(col, vec3(0.299, 0.587, 0.114));

  // 降饱和（水彩不是照相写实，颜色要"退"一点）
  col = mix(vec3(luma), col, 0.87);

  // 暖黄偏移
  col *= mix(vec3(1.0, 1.0, 1.0), vec3(1.055, 1.005, 0.905), uWarmth);

  // 提亮暗部（胶片宽容度，画面不再死黑）
  col = pow(clamp(col, 0.0, 1.0), vec3(0.84));

  // 高光轻微压缩
  col -= 0.05 * smoothstep(0.72, 1.0, luma);

  // 暗部染一点暖棕
  col = mix(col, col * vec3(1.04, 1.0, 0.94) + vec3(0.012, 0.008, 0.0), 0.6);

  col = clamp(col, 0.0, 1.0);

  // 4. 纸纹 + 胶片颗粒
  float paper = vnoise(uv * uResolution * 0.42);
  col += (paper - 0.5) * 0.030;

  float g = hash(uv * uResolution + fract(uTime) * 137.0);
  // 颗粒暗部更明显
  col += (g - 0.5) * uGrain * (1.0 - luma * 0.55);

  // 5. 暗角
  float d = length(dir);
  float vig = smoothstep(0.40, 0.92, d);
  col *= 1.0 - vig * uVignette;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

export interface WatercolorOptions {
  vignette?: number
  grain?: number
  aberration?: number
  wobble?: number
  warmth?: number
}

export class WatercolorRenderer {
  private target: THREE.WebGLRenderTarget
  private material: THREE.ShaderMaterial
  private postScene = new THREE.Scene()
  private postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>

  constructor(width: number, height: number, opts: WatercolorOptions = {}) {
    this.target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.target.texture },
        uResolution: { value: new THREE.Vector2(width, height) },
        uTime: { value: 0 },
        uVignette: { value: opts.vignette ?? 0.22 },
        uGrain: { value: opts.grain ?? 0.042 },
        uAberration: { value: opts.aberration ?? 1.3 },
        uWobble: { value: opts.wobble ?? 0.4 },
        uWarmth: { value: opts.warmth ?? 1.0 },
      },
    })

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)
    this.quad.frustumCulled = false
    this.postScene.add(this.quad)
  }

  setSize(width: number, height: number) {
    this.target.setSize(width, height)
    this.material.uniforms.uResolution.value.set(width, height)
  }

  setQuality(level: 'high' | 'medium' | 'low') {
    const u = this.material.uniforms
    if (level === 'high') {
      u.uWobble.value = 0.4
      u.uGrain.value = 0.042
      u.uVignette.value = 0.22
    } else if (level === 'medium') {
      u.uWobble.value = 0.25
      u.uGrain.value = 0.032
      u.uVignette.value = 0.19
    } else {
      u.uWobble.value = 0.0
      u.uGrain.value = 0.024
      u.uVignette.value = 0.16
    }
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, time: number) {
    this.material.uniforms.uTime.value = time
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(this.postScene, this.postCamera)
  }

  dispose() {
    this.target.dispose()
    this.material.dispose()
    this.quad.geometry.dispose()
  }
}
