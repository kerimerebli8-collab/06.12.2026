import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
let browser
const errors = []
function cleanup() { try { server.kill('SIGTERM') } catch {} }
async function fail(msg) { console.error(`smoke: FAIL — ${msg}`); await browser?.close().catch(() => {}); cleanup(); process.exit(1) }
async function openGame() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'az-Latn-AZ' })
  const page = await context.newPage()
  page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', e => errors.push(String(e)))
  page.on('response', r => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`))
  await page.goto(url)
  await page.waitForSelector('.faraway-title.is-visible', { timeout: 30_000 })
  if (!(await page.locator('link[rel="manifest"]').getAttribute('href')).includes('manifest.webmanifest')) throw new Error('PWA manifest link missing')
  const manifest = await page.evaluate(() => fetch('./manifest.webmanifest').then(r => r.json()))
  if (manifest.display !== 'standalone' || !manifest.icons?.length) throw new Error('PWA manifest is incomplete')
  await page.evaluate(() => navigator.serviceWorker.ready)
  if (await page.locator('.faraway-install-button').isVisible()) throw new Error('Install button appeared before Escape')
  if (await page.locator('.faraway-intro.is-visible').count()) throw new Error('AETHRON intro appeared before form submission')
  if (!(await page.locator('.faraway-title svg').count())) throw new Error('Animated entry illustration missing')
  if (!(await page.locator('.faraway-start').inputValue()).includes('Təpəyə')) throw new Error('Azerbaijani start label missing')
  return { context, page }
}
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(url)).ok) break } catch {} await new Promise(r => setTimeout(r, 250)) }
  browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] }).catch(async () => {
    try { return await chromium.launch({ args: ['--ignore-gpu-blocklist'], channel: 'chrome' }) }
    catch { return chromium.launch({ args: ['--ignore-gpu-blocklist'], executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' }) }
  })
  const { context, page } = await openGame()
  await page.screenshot({ path: `${out}/01-faraway-title.png` })
  await page.locator('#faraway-name').fill('Sınaqçı')
  await page.locator('#faraway-email').fill('not-an-email')
  await page.locator('#subscribe').check()
  await page.waitForTimeout(5000)
  await page.locator('.faraway-start').click()
  if (await page.evaluate(() => window.__game.game.mode !== 'title')) throw new Error('Entry form accepted an invalid email')
  if (await page.locator('.faraway-intro.is-visible').count()) throw new Error('Invalid entry triggered the AETHRON intro')
  await page.locator('#faraway-email').fill('traveller@example.com')
  await page.locator('.faraway-start').click()
  await page.waitForSelector('.faraway-intro.is-visible .faraway-intro-aethron.is-active')
  if (!(await page.locator('.faraway-intro-aethron .faraway-intro-brand').innerText()).match(/AETHRON\s+studio/)) throw new Error('AETHRON studio intro missing after valid entry')
  if (!(await page.locator('.faraway-intro-aethron .faraway-intro-logo').evaluate(img => img.naturalWidth > 0))) throw new Error('AETHRON logo did not load')
  if (await page.locator('.faraway-intro').evaluate(el => getComputedStyle(el).backgroundColor) !== 'rgb(0, 0, 0)') throw new Error('AETHRON intro background is not black')
  await page.screenshot({ path: `${out}/01-aethron-intro.png` })
  await page.waitForSelector('.faraway-intro-hobbies.is-active')
  if (!(await page.locator('.faraway-intro-hobbies .faraway-intro-brand').innerText()).match(/HOBBIES\s+games/)) throw new Error('HOBBIES games intro missing')
  if (!(await page.locator('.faraway-intro-hobbies .faraway-intro-logo').evaluate(img => img.naturalWidth > 0))) throw new Error('HOBBIES logo did not load')
  await page.screenshot({ path: `${out}/02-hobbies-intro.png` })
  await page.waitForFunction(() => window.__game?.game?.mode === 'playing' && !window.__game.game.frozen)
  await page.waitForSelector('.faraway-hud.is-visible')
  await page.keyboard.press('KeyR')
  await page.waitForTimeout(100)
  const flippedCanvas = await page.locator('#game').evaluate(el => getComputedStyle(el).transform)
  if (flippedCanvas === 'none') throw new Error('Screen flip did not rotate the game canvas')
  const flipButton = page.locator('.faraway-flip-trigger')
  if (await flipButton.getAttribute('aria-pressed') !== 'true') throw new Error('Screen flip button state was not updated')
  await page.keyboard.press('KeyR')
  await page.waitForTimeout(100)
  if (await flipButton.getAttribute('aria-pressed') !== 'false') throw new Error('Screen flip did not return to normal')
  const before = await page.evaluate(() => { const p = window.__game.game.player.feet; return { x: p.x, z: p.z } })
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1600); await page.keyboard.up('KeyW')
  const after = await page.evaluate(() => { const p = window.__game.game.player.feet; return { x: p.x, z: p.z } })
  const moved = Math.hypot(after.x - before.x, after.z - before.z)
  if (moved < 0.3) throw new Error(`Faraway player did not move (${moved.toFixed(2)}m)`)
  await page.screenshot({ path: `${out}/03-faraway-play.png` })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.__game?.game?.mode === 'paused')
  await page.waitForSelector('.faraway-pause-screen.is-visible')
  await page.waitForSelector('.faraway-install-button:not([hidden])')
  if (!(await page.locator('.faraway-install-button').isVisible())) throw new Error('Install button did not appear after Escape')
  const installBounds = await page.locator('.faraway-install-button').boundingBox()
  const installPauseBounds = await page.locator('.faraway-pause-card').boundingBox()
  if (!installBounds || !installPauseBounds || installBounds.y < installPauseBounds.y || installBounds.y + installBounds.height > installPauseBounds.y + installPauseBounds.height) {
    throw new Error('Install button is outside the visible pause card')
  }
  await page.waitForTimeout(500)
  const pauseBounds = await page.locator('.faraway-pause-card').boundingBox()
  if (!pauseBounds) throw new Error('Faraway pause card is missing')
  const viewport = page.viewportSize()
  const pauseCenterX = pauseBounds.x + pauseBounds.width / 2
  const pauseCenterY = pauseBounds.y + pauseBounds.height / 2
  if (Math.abs(pauseCenterX - viewport.width / 2) > 3 || Math.abs(pauseCenterY - viewport.height / 2) > 3) {
    throw new Error(`Faraway pause card is not centered (${pauseCenterX.toFixed(1)}, ${pauseCenterY.toFixed(1)})`)
  }
  await page.screenshot({ path: `${out}/04-faraway-pause.png` })
  await page.locator('.faraway-continue').click()
  await page.waitForFunction(() => window.__game?.game?.mode === 'playing')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('faraway3.save')))
  if (saved?.name !== 'Sınaqçı' || saved?.email || saved?.locale !== 'az' || !Array.isArray(saved?.stars)) throw new Error('Faraway local story save was not persisted correctly')
  if (errors.length) throw new Error(`browser errors:\n  ${errors.join('\n  ')}`)
  await context.close(); await browser.close(); cleanup()
  console.log(`smoke: OK — animated entry form, player movement, pause/resume and local progress save verified; screenshots in ${out}/`)
} catch (err) { await fail(err?.message ?? String(err)) }
