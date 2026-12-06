// node --test room.test.mjs   (starts the room on an OS-assigned loopback port)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import { MARKER, startRoom } from './server.mjs'

async function withRoom(options, fn) {
  const room = startRoom({ port: 0, quiet: true, tickMs: 40, allowedOrigins: ['https://game.example'], ...options })
  const port = await room.ready
  try {
    await fn(port, room)
  } finally {
    await room.close()
  }
}

/** A tiny client that queues messages and lets a test wait for one of a given type. */
function client(port, { build = MARKER, resume, origin = 'https://game.example' } = {}) {
  const q = new URLSearchParams({ build })
  if (resume) q.set('resume', resume)
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?${q}`, { headers: origin ? { origin } : {} })
  const inbox = []
  const waiters = []
  let closed = null
  ws.on('message', d => {
    const msg = JSON.parse(d.toString())
    const i = waiters.findIndex(w => w.match(msg))
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg)
    else inbox.push(msg)
  })
  const closedP = new Promise(resolve => ws.on('close', (code, reason) => resolve((closed = { code, reason: reason.toString() }))))
  ws.on('error', () => {})
  return {
    ws,
    send: m => ws.send(JSON.stringify(m)),
    next(type, pred = () => true, ms = 2000) {
      const match = m => m.type === type && pred(m)
      const i = inbox.findIndex(match)
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0])
      return new Promise((resolve, reject) => {
        const w = { match, resolve }
        waiters.push(w)
        setTimeout(() => {
          // A timed-out wait must not swallow a later message.
          const k = waiters.indexOf(w)
          if (k >= 0) waiters.splice(k, 1)
          reject(new Error(`timed out waiting for ${type}`))
        }, ms)
      })
    },
    closed: () => (closed ? Promise.resolve(closed) : closedP),
    close: () => ws.close(),
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

test('health reports the marker and capacity', async () => {
  await withRoom({}, async port => {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`)
    const body = await res.json()
    assert.equal(body.ok, true)
    assert.equal(body.marker, MARKER)
    assert.equal(body.capacity, 8)
  })
})

test('two travellers see each other in the state snapshots', async () => {
  await withRoom({}, async port => {
    const a = client(port)
    const b = client(port)
    const wa = await a.next('welcome')
    const wb = await b.next('welcome')
    assert.notEqual(wa.id, wb.id)
    assert.ok(wa.resume.length > 16)
    a.send({ type: 'pose', x: 1, z: 2, yaw: 0.5, m: 1 })
    const s = await b.next('state', m => m.p.some(p => p[0] === wa.id))
    const pa = s.p.find(p => p[0] === wa.id)
    assert.deepEqual(pa, [wa.id, 1, 2, 0.5, 1])
    a.close()
    b.close()
  })
})

test('a full room turns newcomers away so they play alone', async () => {
  await withRoom({ capacity: 2 }, async port => {
    const a = client(port)
    const b = client(port)
    await a.next('welcome')
    await b.next('welcome')
    const c = client(port)
    const full = await c.next('full')
    assert.equal(full.capacity, 2)
    assert.equal((await c.closed()).code, 4003)
    a.close()
    b.close()
  })
})

test('likes need range and facing, and are rate limited', async () => {
  await withRoom({}, async port => {
    const a = client(port)
    const b = client(port)
    const wa = await a.next('welcome')
    const wb = await b.next('welcome')
    // A at the origin looking toward -z (yaw 0); B 4 m ahead of A.
    a.send({ type: 'pose', x: 0, z: 0, yaw: 0, m: 0 })
    b.send({ type: 'pose', x: 0, z: -4, yaw: Math.PI, m: 0 })
    await sleep(80)
    a.send({ type: 'like', to: wb.id })
    assert.equal((await b.next('liked')).from, wa.id)
    assert.equal((await a.next('likeOk')).to, wb.id)
    // Again at once: too soon.
    a.send({ type: 'like', to: wb.id })
    assert.equal((await a.next('likeNo')).reason, 'soon')
    // B cannot like A while facing away from A.
    b.send({ type: 'pose', x: 0, z: -4, yaw: 0, m: 0 })
    await sleep(80)
    b.send({ type: 'like', to: wa.id })
    assert.equal((await b.next('likeNo')).reason, 'facing')
    // Nor like itself or a stranger id.
    b.send({ type: 'like', to: wb.id })
    assert.equal((await b.next('likeNo')).reason, 'gone')
    a.close()
    b.close()
  })
})

test('far likes are refused and teleports are walked out at sprint speed', async () => {
  await withRoom({}, async port => {
    const a = client(port)
    const b = client(port)
    const wa = await a.next('welcome')
    const wb = await b.next('welcome')
    a.send({ type: 'pose', x: 0, z: 0, yaw: 0, m: 0 })
    b.send({ type: 'pose', x: 0, z: -30, yaw: 0, m: 0 })
    await sleep(80)
    a.send({ type: 'like', to: wb.id })
    assert.equal((await a.next('likeNo')).reason, 'far')
    // A claims to jump 30 m in one message: the accepted position moves at most ~one sprint step.
    a.send({ type: 'pose', x: 0, z: -29, yaw: 0, m: 1 })
    const s = await b.next('state', m => m.p.some(p => p[0] === wa.id && p[2] < 0))
    const za = s.p.find(p => p[0] === wa.id)[2]
    assert.ok(za > -5, `accepted z ${za} should be near the start`)
    // Positions outside the walkable disc are clamped onto it.
    b.send({ type: 'pose', x: 500, z: 0, yaw: 0, m: 0 })
    a.close()
    b.close()
  })
})

test('a resume token reclaims the same seat and retires the old socket', async () => {
  await withRoom({}, async port => {
    const a = client(port)
    const wa = await a.next('welcome')
    const a2 = client(port, { resume: wa.resume })
    const w2 = await a2.next('welcome')
    assert.equal(w2.id, wa.id)
    assert.equal((await a.closed()).code, 4001)
    a2.close()
  })
})

test('foreign origins and wrong builds are refused', async () => {
  await withRoom({}, async port => {
    const evil = client(port, { origin: 'https://evil.example' })
    const res = await evil.closed()
    assert.equal(res.code, 1006)
    const old = client(port, { build: 'faraway-room-v0' })
    assert.equal((await old.closed()).code, 4002)
  })
})

test('a flooding client is disconnected', async () => {
  await withRoom({ msgPerSecond: 10 }, async port => {
    const a = client(port)
    await a.next('welcome')
    for (let i = 0; i < 20; i++) a.send({ type: 'pose', x: 0, z: 0, yaw: 0, m: 0 })
    assert.equal((await a.closed()).code, 1008)
  })
})

test('healthz shares the head-count with allowlisted pages only', async () => {
  await withRoom({}, async port => {
    const get = origin => fetch(`http://127.0.0.1:${port}/healthz`, { headers: origin ? { origin } : {} })
    const mine = await get('https://game.example')
    assert.equal(mine.headers.get('access-control-allow-origin'), 'https://game.example')
    assert.equal((await mine.json()).players, 0)
    assert.equal((await get('https://evil.example')).headers.get('access-control-allow-origin'), null)
    assert.equal((await get()).headers.get('access-control-allow-origin'), null)
  })
})

test('a new drawing reaches everyone else on the hill at once, and newcomers get the recent ones', async () => {
  await withRoom({ noteEveryMs: 300 }, async port => {
    const a = client(port)
    const b = client(port)
    const wa = await a.next('welcome')
    assert.deepEqual((await b.next('welcome')).notes, [])
    a.send({ type: 'note', id: 42 })
    assert.deepEqual(await b.next('note'), { type: 'note', id: 42, from: wa.id })
    // The sender already shows its own drawing: no echo.
    await assert.rejects(a.next('note', () => true, 200))
    // Only positive integer ids travel, and a second note inside the window is dropped.
    for (const id of [-1, 0, 1.5, '7', null, 2 ** 40]) a.send({ type: 'note', id })
    a.send({ type: 'note', id: 43 })
    await assert.rejects(b.next('note', () => true, 200))
    await sleep(320)
    a.send({ type: 'note', id: 43 })
    assert.equal((await b.next('note')).id, 43)
    await sleep(320)
    // Redrawing keeps the id: it moves to the newest end rather than appearing twice.
    a.send({ type: 'note', id: 42 })
    assert.equal((await b.next('note')).id, 42)
    const c = client(port)
    assert.deepEqual((await c.next('welcome')).notes, [43, 42])
    a.close()
    b.close()
    c.close()
  })
})
