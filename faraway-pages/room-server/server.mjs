// 远方 · Faraway — the shared-hill room.
//
// One room with CAPACITY seats. Travellers who find a free seat share the hill and see each other
// as faint silhouettes; everyone else plays alone (the client falls back to single-player).
// Players interact through a "like" sent to someone you stand near and face, and by telling the
// hill about a drawing they just left, so everyone else sees it bloom at once.
//
// The server owns the accepted state: each seat's position is clamped to the walkable disc and
// may only move as fast as a sprinting traveller; likes are checked for range, facing, and rate
// limits here, never trusted from the sender. No names or accounts are involved. Drawings never
// pass through here: only a note's id does, and each client fetches the drawing itself from the
// game's own server, which decides what may be shown.
//
// Protocol (JSON text frames), marker `faraway-room-v1`:
//   connect  wss://HOST/ws?build=faraway-room-v1[&resume=TOKEN]
//   <- {type:'welcome', marker, id, resume, capacity, notes:[id, …]}   notes: left on this hill lately, oldest first
//   <- {type:'full', capacity}                        then close 4003
//   <- {type:'state', t, p:[[id, x, z, yaw, moving], …]}  10 Hz, every connected seat with a pose
//   -> {type:'pose', x, z, yaw, m}                    yaw: forward = (-sin yaw, -cos yaw)
//   -> {type:'like', to}
//   <- {type:'liked', from} | {type:'likeOk', to} | {type:'likeNo', to, reason}
//   -> {type:'note', id}                              after saving a drawing on the game's server
//   <- {type:'note', id, from}                        to everyone else on the hill
//   close 4001 seat resumed elsewhere · 4002 build mismatch · 4003 room full · 1008 flooding
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'

export const MARKER = 'faraway-room-v1'
/** Deployment release (the wire protocol stays MARKER: older clients ignore the note frames). */
export const RELEASE = 3

const DEFAULTS = {
  host: '127.0.0.1',
  port: 9090,
  capacity: 8,
  maxSockets: 48,
  graceMs: 20_000,
  tickMs: 100,
  pingMs: 15_000,
  walkRadius: 70, // the client's hard boundary
  maxSpeed: 9, // m/s: sprint 6.2 plus jump carry and network jitter
  likeRange: 7,
  likeCos: Math.cos((40 * Math.PI) / 180),
  likeEveryMs: 1500,
  likeSameMs: 8000,
  noteEveryMs: 10_000, // the game's server allows one save per 15 s per account
  recentNotes: 24,
  msgPerSecond: 30,
  allowedOrigins: [],
}

/** Parse `ALLOWED_ORIGINS` (comma-separated exact origins such as https://game.example). */
export function parseOrigins(value) {
  return String(value || '')
    .split(',')
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

const round = (v, k) => Math.round(v * k) / k
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a))

export function startRoom(options = {}) {
  const o = { ...DEFAULTS, ...options }
  const allowed = new Set(o.allowedOrigins)
  const seats = new Map() // id -> seat
  const byToken = new Map() // resume token -> seat
  const notes = [] // ids of drawings left on this hill lately, oldest first
  let nextId = 1
  let sockets = 0
  const startedAt = Date.now()

  const connected = () => [...seats.values()].filter(s => s.ws)

  const http = createServer((req, res) => {
    const path = (req.url || '/').split('?')[0]
    if (req.method === 'GET' && path === '/healthz') {
      // The game's own pages (allowlisted origins only) read the live head-count for the title card.
      const origin = String(req.headers.origin || '').replace(/\/+$/, '')
      const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin' }
      if (origin && allowed.has(origin)) headers['access-control-allow-origin'] = origin
      res.writeHead(200, headers)
      res.end(JSON.stringify({ ok: true, marker: MARKER, release: RELEASE, players: connected().length, seats: seats.size, capacity: o.capacity, uptime: Math.round((Date.now() - startedAt) / 1000) }))
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })

  http.on('upgrade', (req, socket, head) => {
    let url
    try {
      url = new URL(req.url || '/', 'http://room.local')
    } catch {
      return reject(socket, 400)
    }
    if (url.pathname !== '/ws') return reject(socket, 404)
    // Browsers always send Origin; only the game's own pages may join. (Non-browser clients
    // without an Origin gain nothing beyond what the page shows anyone.)
    const origin = req.headers.origin
    if (origin && !allowed.has(origin.replace(/\/+$/, '')) && !sameHost(origin, req.headers.host)) return reject(socket, 403)
    if (sockets >= o.maxSockets) return reject(socket, 503)
    wss.handleUpgrade(req, socket, head, ws => onConnection(ws, url.searchParams))
  })

  function reject(socket, code) {
    socket.write(`HTTP/1.1 ${code} ${code === 403 ? 'Forbidden' : code === 404 ? 'Not Found' : code === 503 ? 'Service Unavailable' : 'Bad Request'}\r\nConnection: close\r\n\r\n`)
    socket.destroy()
  }

  function send(ws, msg) {
    if (!ws || ws.readyState !== ws.OPEN) return
    if (ws.bufferedAmount > 64 * 1024) {
      ws.terminate()
      return
    }
    ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg))
  }

  function onConnection(ws, params) {
    sockets += 1
    ws.isAlive = true
    ws.on('pong', () => (ws.isAlive = true))
    ws.on('error', () => {})
    let seat = null
    ws.on('close', () => {
      sockets -= 1
      if (seat && seat.ws === ws) {
        seat.ws = null
        seat.dropAt = Date.now()
        log(`leave #${seat.id} (${connected().length}/${o.capacity})`)
      }
    })

    if (params.get('build') !== MARKER) {
      send(ws, { type: 'error', reason: 'build' })
      ws.close(4002, 'build mismatch')
      return
    }
    const token = params.get('resume')
    const resumed = token ? byToken.get(token) : undefined
    if (resumed) {
      if (resumed.ws) {
        const old = resumed.ws
        resumed.ws = null
        old.close(4001, 'seat resumed elsewhere')
      }
      seat = resumed
      seat.ws = ws
      seat.dropAt = 0
      // The traveller may have walked on while the socket was down: take the next pose as it is.
      seat.posed = false
    } else {
      if (seats.size >= o.capacity) {
        send(ws, { type: 'full', capacity: o.capacity })
        ws.close(4003, 'room full')
        return
      }
      seat = { id: nextId++, token: randomBytes(18).toString('base64url'), ws, x: 0, z: 0, yaw: 0, m: 0, posed: false, lastPoseAt: 0, lastLikeAt: 0, lastNoteAt: 0, liked: new Map(), dropAt: 0, window: 0, count: 0 }
      seats.set(seat.id, seat)
      byToken.set(seat.token, seat)
    }
    log(`${resumed ? 'resume' : 'join'} #${seat.id} (${connected().length}/${o.capacity})`)
    send(ws, { type: 'welcome', marker: MARKER, id: seat.id, resume: seat.token, capacity: o.capacity, notes: notes.slice() })

    ws.on('message', (data, isBinary) => {
      if (seat.ws !== ws) return
      const now = Date.now()
      if (now - seat.window >= 1000) {
        seat.window = now
        seat.count = 0
      }
      if (++seat.count > o.msgPerSecond) {
        ws.close(1008, 'too many messages')
        return
      }
      if (isBinary) return
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'pose') onPose(seat, msg, now)
      else if (msg.type === 'like') onLike(seat, msg, now)
      else if (msg.type === 'note') onNote(seat, msg, now)
    })
  }

  function onPose(seat, msg, now) {
    const { x, z, yaw } = msg
    if (![x, z, yaw].every(v => typeof v === 'number' && Number.isFinite(v))) return
    let nx = x
    let nz = z
    const r = Math.hypot(nx, nz)
    if (r > o.walkRadius) {
      nx *= o.walkRadius / r
      nz *= o.walkRadius / r
    }
    if (seat.posed) {
      // Accepted positions move no faster than a sprinting traveller (teleports are walked out).
      const dt = Math.min(1, Math.max(0.05, (now - seat.lastPoseAt) / 1000))
      const step = o.maxSpeed * dt + 0.25
      const dx = nx - seat.x
      const dz = nz - seat.z
      const d = Math.hypot(dx, dz)
      if (d > step) {
        nx = seat.x + (dx / d) * step
        nz = seat.z + (dz / d) * step
      }
    }
    seat.x = nx
    seat.z = nz
    seat.yaw = wrapAngle(yaw)
    seat.m = msg.m ? 1 : 0
    seat.posed = true
    seat.lastPoseAt = now
  }

  function onLike(seat, msg, now) {
    const to = msg.to
    const target = typeof to === 'number' ? seats.get(to) : undefined
    const no = reason => send(seat.ws, { type: 'likeNo', to, reason })
    if (!target || target === seat || !target.ws) return no('gone')
    if (!seat.posed || !target.posed) return no('far')
    if (now - seat.lastLikeAt < o.likeEveryMs) return no('soon')
    if (now - (seat.liked.get(target.id) || 0) < o.likeSameMs) return no('soon')
    const dx = target.x - seat.x
    const dz = target.z - seat.z
    const d = Math.hypot(dx, dz)
    if (d > o.likeRange) return no('far')
    if (d > 1.2) {
      const facing = (-Math.sin(seat.yaw) * dx - Math.cos(seat.yaw) * dz) / d
      if (facing < o.likeCos) return no('facing')
    }
    seat.lastLikeAt = now
    seat.liked.set(target.id, now)
    send(target.ws, { type: 'liked', from: seat.id })
    send(seat.ws, { type: 'likeOk', to: target.id })
  }

  function onNote(seat, msg, now) {
    const id = msg.id
    if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) return
    if (now - seat.lastNoteAt < o.noteEveryMs) return
    seat.lastNoteAt = now
    // A redrawn note keeps its id: move it to the newest end instead of listing it twice.
    const at = notes.indexOf(id)
    if (at !== -1) notes.splice(at, 1)
    notes.push(id)
    if (notes.length > o.recentNotes) notes.shift()
    const frame = JSON.stringify({ type: 'note', id, from: seat.id })
    for (const s of connected()) if (s !== seat) send(s.ws, frame)
  }

  const tick = setInterval(() => {
    const now = Date.now()
    for (const s of seats.values()) {
      if (!s.ws && s.dropAt && now - s.dropAt > o.graceMs) {
        seats.delete(s.id)
        byToken.delete(s.token)
      }
    }
    const live = connected()
    if (!live.length) return
    const p = live.filter(s => s.posed).map(s => [s.id, round(s.x, 100), round(s.z, 100), round(s.yaw, 1000), s.m])
    const frame = JSON.stringify({ type: 'state', t: now, p })
    for (const s of live) send(s.ws, frame)
  }, o.tickMs)

  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate()
        continue
      }
      ws.isAlive = false
      ws.ping()
    }
  }, o.pingMs)

  function log(line) {
    if (!o.quiet) console.log(`[room] ${line}`)
  }

  const ready = new Promise(resolve => http.listen(o.port, o.host, () => resolve(http.address().port)))

  async function close() {
    clearInterval(tick)
    clearInterval(ping)
    for (const ws of wss.clients) ws.close(1012, 'server restarting')
    await new Promise(resolve => http.close(() => resolve()))
    for (const ws of wss.clients) ws.terminate()
  }

  return { ready, close, seats }
}

function sameHost(origin, host) {
  try {
    return !!host && new URL(origin).host === host
  } catch {
    return false
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || DEFAULTS.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
  const room = startRoom({ host: process.env.HOST || DEFAULTS.host, port, allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS) })
  room.ready.then(p => console.log(`[room] ${MARKER} listening on ${process.env.HOST || DEFAULTS.host}:${p}`))
  const stop = () => room.close().then(() => process.exit(0))
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
}
