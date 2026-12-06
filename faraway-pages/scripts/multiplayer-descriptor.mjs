// Node-side helper for vite.config.ts (kept out of the browser tsconfig, which has no Node types).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Multiplayer discovery (the shared hill): `multiplayer/config.json` → same-origin
 * `multiplayer/bootstrap.json`. Mirrors the platform helper (game-dev/scripts/multiplayer-config.mjs):
 * only public WSS /ws endpoints are published; loopback WS is accepted for local preview only, and
 * GAME_MULTIPLAYER_SIGNALING_URL overrides the endpoint (local tests).
 */
export function multiplayerConfig(root, publish) {
  const source = join(root, 'multiplayer', 'config.json')
  if (!existsSync(source)) return null
  const config = JSON.parse(readFileSync(source, 'utf8'))
  if (typeof config.build !== 'string' || !/^[a-zA-Z0-9._-]{1,100}$/.test(config.build)) throw new Error('Invalid multiplayer build identifier')
  const signalingUrl = process.env.GAME_MULTIPLAYER_SIGNALING_URL || config.signalingUrl || ''
  const iceTransportPolicy = process.env.GAME_MULTIPLAYER_ICE_POLICY || config.iceTransportPolicy || 'all'
  if (!['all', 'relay'].includes(iceTransportPolicy)) throw new Error('Invalid multiplayer ICE policy')
  if (signalingUrl) {
    let url
    try {
      url = new URL(signalingUrl)
    } catch {
      throw new Error('Invalid multiplayer service endpoint')
    }
    const hostname = url.hostname.replace(/\.$/, '')
    const loopback = ['localhost', '[::1]', '[::]', '0.0.0.0'].includes(hostname) || hostname.endsWith('.localhost') || /^127\./.test(hostname)
    const local = url.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if ((publish && loopback) || (url.protocol !== 'wss:' && (!local || publish)) || url.username || url.password || url.search || url.hash || url.pathname !== '/ws') {
      throw new Error('Multiplayer requires a public WSS /ws endpoint; loopback WS is only for local preview')
    }
  }
  return { version: 1, build: config.build, signalingUrl, iceTransportPolicy }
}

/** @returns {import('vite').Plugin} */
export function multiplayerDescriptor() {
  const serve = (req, res) => {
    let config = null
    try {
      config = multiplayerConfig(process.cwd(), false)
    } catch {
      config = null
    }
    const body = JSON.stringify(config ?? { error: 'multiplayer_unavailable' })
    res.writeHead(config?.signalingUrl ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  const route = (req, res, next) => {
    const path = (req.url ?? '').split('?')[0]
    if (path.endsWith('/multiplayer/bootstrap.json') && (req.method === 'GET' || req.method === 'HEAD')) serve(req, res)
    else next()
  }
  return {
    name: 'multiplayer-descriptor',
    configureServer: server => void server.middlewares.use(route),
    configurePreviewServer: server => void server.middlewares.use(route),
    generateBundle() {
      const config = multiplayerConfig(process.cwd(), true)
      if (config) this.emitFile({ type: 'asset', fileName: 'multiplayer/bootstrap.json', source: JSON.stringify(config, null, 2) + '\n' })
    },
  }
}
