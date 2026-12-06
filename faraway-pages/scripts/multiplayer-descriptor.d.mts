import type { Plugin } from 'vite'

export function multiplayerConfig(root: string, publish: boolean): { version: 1; build: string; signalingUrl: string; iceTransportPolicy: string } | null
export function multiplayerDescriptor(): Plugin
