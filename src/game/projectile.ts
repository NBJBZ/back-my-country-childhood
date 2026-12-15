/**
 * 扔出去的东西。
 *
 * 石头走一条简单的抛物线，命中可砸的东西或人就算数。
 * 不做物理刚体，也不做弹跳——扔偏了滚两下就没了，免得村里满地石头。
 */
import * as THREE from 'three'

export interface HitHooks {
  /** 命中可破坏物 */
  hitBreakable: (point: THREE.Vector3) => boolean
  /** 命中人 */
  hitPerson: (point: THREE.Vector3) => boolean
}

export class Projectiles {
  readonly group = new THREE.Group()

  private live: { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }[] = []

  private readonly geo = new THREE.IcosahedronGeometry(0.09, 0)
  private readonly mat = new THREE.MeshStandardMaterial({ color: 0x8d8778, roughness: 0.95 })

  constructor(private readonly hooks: HitHooks) {
    this.group.name = 'projectiles'
  }

  throw(from: THREE.Vector3, dir: THREE.Vector3): void {
    // 同时最多十颗，多了就把最老的扔掉
    if (this.live.length >= 10) {
      const old = this.live.shift()
      if (old) this.group.remove(old.mesh)
    }

    const mesh = new THREE.Mesh(this.geo, this.mat)
    mesh.castShadow = true
    mesh.position.copy(from)
    this.group.add(mesh)
    this.live.push({
      mesh,
      vel: dir.clone().normalize().multiplyScalar(17),
      life: 2.6,
    })
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]
      p.life -= dt
      p.vel.y -= 9.8 * dt
      p.mesh.position.addScaledVector(p.vel, dt)
      p.mesh.rotation.x += dt * 9
      p.mesh.rotation.z += dt * 6

      const grounded = p.mesh.position.y <= 0.06
      const hit = !grounded && (this.hooks.hitBreakable(p.mesh.position) || this.hooks.hitPerson(p.mesh.position))
      if (p.life <= 0 || grounded || hit) {
        this.group.remove(p.mesh)
        this.live.splice(i, 1)
      }
    }
  }
}
