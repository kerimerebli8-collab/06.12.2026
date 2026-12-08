import * as THREE from 'three'
import type { Camera } from 'three'
import type { Wind } from './wind'
import type { RemotePose } from '../net/room'
import { terrainHeight } from './terrain'

/** Other travellers are faint silhouettes with a simple, readable walking pose. */
export class Social {
  readonly group = new THREE.Group()
  readonly others: Array<{ x: number; z: number; yaw: number; moving: boolean }> = []
  focus: null = null
  private readonly travellers = new Map<number, THREE.Group>()
  setNotes(): void {}
  setRemotes(remotes: RemotePose[]): void {
    const seen = new Set<number>()
    for (const remote of remotes) {
      seen.add(remote.id)
      let traveller = this.travellers.get(remote.id)
      if (!traveller) {
        traveller = this.makeTraveller()
        this.travellers.set(remote.id, traveller)
        this.group.add(traveller)
      }
      traveller.position.set(remote.x, terrainHeight(remote.x, remote.z), remote.z)
      traveller.rotation.y = remote.yaw
      traveller.visible = true
    }
    for (const [id, traveller] of this.travellers) {
      if (!seen.has(id)) {
        traveller.visible = false
      }
    }
    this.others.length = 0
    for (const remote of remotes) this.others.push({ x: remote.x, z: remote.z, yaw: remote.yaw, moving: remote.moving })
  }
  bloom(): void {}
  pulse(): void {}
  update(_dt: number, _camera: Camera, _active: boolean, _wind: Wind): void {}

  private makeTraveller(): THREE.Group {
    const group = new THREE.Group()
    const material = new THREE.MeshStandardMaterial({
      color: 0x8fa5b4,
      transparent: true,
      opacity: 0.52,
      roughness: 0.9,
      depthWrite: false,
      emissive: 0x1a2c38,
      emissiveIntensity: 0.35,
    })
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 1.05, 4, 8), material)
    body.position.y = 1.12
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), material)
    head.position.y = 2.02
    const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.58, 1.25, 10), material)
    cloak.position.y = 0.78
    cloak.rotation.y = Math.PI
    group.add(body, head, cloak)
    group.traverse(object => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = false
        object.receiveShadow = false
        object.renderOrder = 2
      }
    })
    return group
  }
}
