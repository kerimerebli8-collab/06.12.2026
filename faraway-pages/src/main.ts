import './styles/main.css'
import './styles/faraway.css'
import { Audio } from './engine/audio'
import { I18n, resolveLocale } from './engine/i18n'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { initPhysics } from './engine/physics'
import { Renderer, suggestQuality } from './engine/renderer'
import { SAVE_KEY, SaveStore } from './engine/save'
import { Game } from './game/game'
import { Room } from './net/room'
import { FarawayUi } from './ui/faraway'
import { TouchControls } from './ui/touch'

if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
    .catch(error => console.error('Servis işçisi qeydiyyatdan keçə bilmədi:', error))
}

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const root = document.getElementById('ui')!
  const save = new SaveStore()
  const i18n = new I18n(resolveLocale(save.data.locale, navigator.languages))
  // The remix's story and player-facing copy are intentionally Azerbaijani.
  i18n.set('az')
  if (save.data.locale !== 'az') save.update({ locale: 'az' })
  const input = new Input(canvas)
  const audio = new Audio()
  audio.setVolumes(save.data.musicVolume, save.data.sfxVolume, save.data.muted)
  const ui = new FarawayUi(root, () => start(), () => resume(), () => pause())
  let pointerLockWasActive = false
  const room = new Room()
  room.onStatus = (status) => ui.setRoomStatus(status, room.count)
  ui.setRoomStatus(room.status, room.count)
  ui.setName(save.data.name)
  ui.setProgress(save.data.stars.length)

  await document.fonts.ready
  await initPhysics()
  const requested = new URLSearchParams(location.search).get('q')
  const quality = requested === 'low' || requested === 'medium' || requested === 'high' ? requested : (save.data.quality || suggestQuality())
  const renderer = new Renderer(canvas, quality)
  const game = new Game(renderer, input, audio, quality)
  game.reducedMotion = save.data.reducedMotion
  game.encounters.restore({ stars: save.data.stars, fox: save.data.fox, awake: save.data.awake })
  game.encounters.onPersist = p => save.update({ stars: [...p.stars], fox: p.fox, awake: p.awake })
  game.encounters.onStar = count => { ui.setProgress(count); audio.play('pickup') }
  game.encounters.onSound = () => audio.play('pickup')
  game.onCaption = caption => ui.caption(caption)

  let loop: GameLoop
  function start(): void {
    const name = ui.name || save.data.name || 'Səyahətçi'
    if (name !== save.data.name) save.update({ name })
    ui.setName(name)
    audio.unlock()
    game.start()
    game.frozen = true
    void room.start()
    ui.showHud()
    loop.resetAccumulator()
    input.lockPointer()
  }
  function pause(): void {
    if (game.mode !== 'playing' || ui.talking) return
    game.pause()
    ui.showPause()
    input.unlockPointer()
  }
  function resume(): void {
    if (game.mode !== 'paused') return
    audio.unlock()
    game.resume()
    ui.showHud()
    loop.resetAccumulator()
    input.lockPointer()
  }
  function toTitle(): void {
    game.toTitle()
    room.stop()
    game.social.setRemotes([])
    input.unlockPointer()
    ui.showTitle()
  }
  function interact(): void {
    if (game.mode !== 'playing' || ui.talking) return
    const lines = game.encounters.interact('az')
    if (!lines) return
    audio.play('ui')
    const personalized = lines.map(([speaker, text]) => [speaker, text.split('{name}').join(save.data.name || 'səyahətçi')] as const)
    ui.openTalk(personalized, () => game.encounters.endDialogue(), game.encounters.focus?.target)
  }
  root.addEventListener('faraway-interact', interact)
  root.addEventListener('faraway-title', toTitle)
  root.addEventListener('faraway-intro-finished', () => { game.frozen = false })

  loop = new GameLoop({
    beforeFrame: () => input.update(),
    step: dt => game.step(dt),
    render: (alpha, frameSeconds) => {
      if (input.consume('pause') && !ui.talking) {
        if (game.mode === 'playing') pause()
        else if (game.mode === 'paused') resume()
      }
      if (input.consume('flip')) ui.toggleScreenFlip()
      if (ui.talking) {
        if (input.consume('interact') || input.consume('jump') || input.consume('confirm')) ui.advanceTalk()
      } else if (input.consume('interact')) interact()
      ui.setPosture(game.player.posture)
      ui.setFocus(game.mode === 'playing' && !ui.talking ? game.encounters.focus?.target ?? null : null)
      ui.frame(frameSeconds)
      loop.paused = game.mode === 'paused'
      game.render(alpha, frameSeconds)
      game.social.setRemotes(room.remotes())
      if (room.online) ui.setRoomStatus('online', room.count)
      const moving = game.mode === 'playing' && game.player.velocity.lengthSq() > 0.04
      if (game.mode === 'playing') room.sendPose(game.player.feet.x, game.player.feet.z, game.player.yaw, moving)
      input.endFrame()
    },
  })
  loop.start()
  canvas.addEventListener('click', () => { if (game.mode === 'playing' && !ui.talking) input.lockPointer() })
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      pointerLockWasActive = true
      return
    }
    if (pointerLockWasActive) {
      pointerLockWasActive = false
      if (game.mode === 'playing' && input.method === 'keyboard' && !ui.talking) pause()
    }
  })
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
  window.addEventListener('game:pause', pause)
  new TouchControls(root, input, () => game.mode === 'playing' && !ui.talking)
  ui.showTitle()
  Object.assign(window, { __game: { game, ui, input, save, renderer, loop } })
}

boot().catch(error => {
  console.error(error)
  const root = document.getElementById('ui')
  if (root) root.innerHTML = `<div class="faraway-error">Oyun başlaya bilmədi. WebGL2 dəstəyi olan müasir brauzerdə yenidən cəhd et.<br><small>${String((error as Error)?.message ?? error).replace(/[<>&]/g, '')}</small></div>`
})

export { SAVE_KEY }
