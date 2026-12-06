// Two-client check of the shared hill. Defaults to a LOCAL room; pass the public Preview URL to check the deployed one:
//   HOST=127.0.0.1 PORT=9090 ALLOWED_ORIGINS=http://127.0.0.1:3002 node room-server/server.mjs
//   PORT=3002 GAME_MULTIPLAYER_SIGNALING_URL=ws://127.0.0.1:9090/ws pnpm exec vite --port 3002 --strictPort
//   node scripts/room-e2e.mjs [http://127.0.0.1:3002/]
// Checks: both travellers join and see each other, a like crosses clients, the drawing pad opens.
// Then a drawing A tells the room about blooms for B at once, and the "Q" chip stays on screen.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const base = process.argv[2] || 'http://127.0.0.1:3002/'
const out = process.env.SHOTS_DIR || 'shots'
mkdirSync(out, { recursive: true })
const args = ['--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium
  .launch({ args, executablePath: process.env.CHROME_PATH || undefined })
  .catch(() => chromium.launch({ args, executablePath: '/usr/bin/chromium' }))
const fail = msg => {
  console.error('FAIL:', msg)
  process.exitCode = 1
}

async function traveller(tag) {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } })
  page.on('pageerror', e => console.log(`[${tag}] pageerror`, e.stack || e.message))
  // ASSETS_FROM=http://127.0.0.1:3000 keeps the page on `base`'s origin (so the room sees that Origin)
  // but loads its files from the local dev server, bypassing a proxy that drops bursts of module requests.
  const assets = process.env.ASSETS_FROM
  if (assets) {
    const origin = new URL(base).origin
    await page.route(u => u.origin === origin, async route => {
      const u = new URL(route.request().url())
      await route.fulfill({ response: await route.fetch({ url: assets + u.pathname + u.search }) })
    })
  }
  await page.goto(`${base}?q=low&play`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__game && window.__frames > 2, null, { timeout: 240000 })
  return page
}

try {
  const a = await traveller('A')
  const b = await traveller('B')
  const seen = p => p.waitForFunction(() => __game.room.status === 'online' && __game.room.remotes().length === 1, null, { timeout: 60000 })
  await Promise.all([seen(a), seen(b)])
  const state = p => p.evaluate(() => ({ status: __game.room.status, count: __game.room.count, remotes: __game.room.remotes().length }))
  console.log('joined  A', JSON.stringify(await state(a)), ' B', JSON.stringify(await state(b)))

  // B stands a few steps in front of A, facing back; A looks at B.
  const { x, y, z, yaw } = await a.evaluate(() => {
    const p = __game.game.player
    return { x: p.feet.x, y: p.feet.y, z: p.feet.z, yaw: p.yaw }
  })
  await a.evaluate(([x, y, z, yaw]) => __game.game.player.teleport(__game.game.player.feet.clone().set(x, y + 0.3, z), yaw, 0), [x, y, z, yaw])
  await b.evaluate(
    ([x, y, z, yaw]) => {
      window.__liked = 0
      const room = __game.room
      const prev = room.onLiked
      room.onLiked = id => {
        window.__liked++
        prev?.(id)
      }
      __game.game.player.teleport(__game.game.player.feet.clone().set(x - Math.sin(yaw) * 3.5, y + 0.8, z - Math.cos(yaw) * 3.5), yaw + Math.PI, 0)
    },
    [x, y, z, yaw],
  )
  await a.waitForFunction(() => __game.game.social.focus?.kind === 'ghost', null, { timeout: 20000 }).catch(() => fail('A never focused the ghost'))
  await a.keyboard.press('KeyE')
  await b.waitForFunction(() => window.__liked > 0, null, { timeout: 15000 }).catch(() => fail('B never received the like'))
  console.log('like    B received', await b.evaluate(() => window.__liked))
  // The one liked sees a card saying so and where the traveller stands (A is ahead of B), and a count.
  await b.waitForTimeout(600)
  const card = p =>
    p.evaluate(() => {
      const el = document.querySelector('.like-toast')
      const c = document.querySelector('.presence-likes')
      return { on: el.classList.contains('is-active'), kind: el.dataset.kind, title: el.querySelector('b').textContent, side: el.querySelector('span').textContent, arrow: !el.querySelector('.like-arrow').hidden, count: c.hidden ? null : c.querySelector('em').textContent }
    })
  const got = await card(b)
  const sent = await card(a)
  console.log('like    B card', JSON.stringify(got), ' A card', JSON.stringify(sent))
  if (!got.on || got.kind !== 'got' || !got.side || !got.arrow || got.count !== '1') fail('B shows no like card with a bearing and a count of 1')
  if (!sent.on || sent.kind !== 'sent') fail('A was not told the like arrived')
  await b.screenshot({ path: `${out}/mp_like_got.png` })
  await a.waitForTimeout(600)
  await a.screenshot({ path: `${out}/mp_ghost.png` })

  // Q opens the drawing pad (a sign-in gate here: nobody is signed in).
  await b.keyboard.press('KeyQ')
  await b.waitForFunction(() => __game.notepad.isOpen, null, { timeout: 15000 }).catch(() => fail('pad did not open'))
  console.log('pad     mode', await b.evaluate(() => __game.notepad.mode), ' frozen', await b.evaluate(() => __game.game.frozen))
  if (await b.evaluate(() => document.querySelector('.note-key')?.classList.contains('is-active'))) fail('the Q chip shows over the open pad')
  await b.waitForTimeout(500)
  await b.screenshot({ path: `${out}/mp_pad.png` })
  await b.keyboard.press('Escape')
  await b.waitForFunction(() => !__game.notepad.isOpen && !__game.game.frozen, null, { timeout: 15000 }).catch(() => fail('Esc did not close the pad'))
  console.log('pad     closed, mode', await b.evaluate(() => __game.game.mode))
  await b.waitForFunction(() => document.querySelector('.note-key')?.classList.contains('is-active'), null, { timeout: 15000 }).catch(() => {})
  const chip = await b.evaluate(() => ({ on: document.querySelector('.note-key')?.classList.contains('is-active'), text: document.querySelector('.note-key')?.textContent }))
  console.log('chip    ', JSON.stringify(chip))
  if (!chip.on) fail('the Q chip is hidden while walking')

  // A drawing A leaves blooms for B at once: only its id crosses the room; B fetches the drawing.
  const noteId =
    Number(process.env.NOTE_ID) || (await b.evaluate(async () => (await (await fetch(new URL('api/notes/random?n=1', document.baseURI))).json()).notes?.[0]?.id ?? 0))
  if (!noteId) fail('no saved note to relay')
  else {
    const byId = r => new URL(r.url()).pathname.endsWith(`/api/notes/${noteId}`)
    const fetched = b.waitForRequest(byId, { timeout: 20000 }).catch(() => null)
    const echoed = a.waitForRequest(byId, { timeout: 3000 }).catch(() => null)
    await a.evaluate(id => __game.room.sendNote(id), noteId)
    if (!(await fetched)) fail('B never fetched the relayed note')
    await b
      .waitForFunction(() => /花|flower/.test(document.querySelector('.caption.is-active span')?.textContent ?? ''), null, { timeout: 20000 })
      .catch(() => fail('B showed no arrival line'))
    const shown = await b.evaluate(id => __game.game.social['flowers'].some(f => f.note.id === id), noteId)
    console.log('note    relayed', noteId, ' B bloomed:', shown, ' caption:', await b.evaluate(() => document.querySelector('.caption span')?.textContent))
    if (!shown) fail("the relayed note is not among B's flowers")
    if (await echoed) fail('the sender fetched its own relay')
    await b.waitForTimeout(400)
    await b.screenshot({ path: `${out}/mp_note_arrived.png` })
  }

  // Leaving: A goes back to the title → B sees the hill empty again.
  await a.evaluate(() => __game.room.stop())
  await b.waitForFunction(() => __game.room.remotes().length === 0, null, { timeout: 15000 }).catch(() => fail('B still sees A after A left'))
  console.log('leave   B remotes', await b.evaluate(() => __game.room.remotes().length))
} catch (err) {
  fail(err.message)
} finally {
  await browser.close()
}
console.log(process.exitCode ? 'room-e2e: FAILED' : 'room-e2e: ok')
