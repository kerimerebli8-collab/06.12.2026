import * as THREE from 'three'
import type { Camera } from 'three'
import type { Wind } from './wind'

/** Offline local stub. No accounts, remote travellers, or shared notes are loaded. */
export class Social {
  readonly group = new THREE.Group()
  readonly others: Array<{ x: number; z: number; yaw: number; moving: boolean }> = []
  focus: null = null
  setNotes(): void {}
  setRemotes(): void {}
  bloom(): void {}
  pulse(): void {}
  update(_dt: number, _camera: Camera, _active: boolean, _wind: Wind): void {}
}
