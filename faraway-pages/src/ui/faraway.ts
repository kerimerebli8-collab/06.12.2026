import type { Line, Target } from '../game/story'
import '../styles/entry-form.css'
import entryFormMarkup from './entry-form.html?raw'
import { mountEntryAnimation } from './entry-animation.js'

const TARGETS: Record<Target, string> = {
  plane: 'təyyarə', hat: 'daş şəkli', sprout: 'zoğ', fox: 'tülkü', rose: 'qızılgül',
  sheep: 'qoyun', box: 'qutu', tapir: 'tapir', shoebill: 'baltaçı quşu', guardian: 'Qoruyucu',
}
const SPEAKERS: Record<string, string> = {
  fox: 'Tülkü', rose: 'Qızılgül', sheep: 'Qoyun', tapir: 'Tapir', shoebill: 'Baltaçı quşu', you: 'Səyahətçi',
  aethron: 'AETHRON studio', ceo: 'ARABLI', admin: 'BABAYEV', hobbies: 'HOBBIES games', creator: 'HUSEYIN', partner: 'Rəsmi tərəfdaşlıq',
}
const CAPTIONS: Record<string, string> = {
  ruin: 'Qoruyucu bulud dənizinin kənarında səssizcə oturur.',
  critter: 'Otların arasında kimsə tərpəndi.',
  edge: 'Külək təpənin kənarında yumşaqca əsir.',
  arrive: 'Bu gün heç yerə tələsmirsən.',
}
const PUBLIC_ASSET_BASE = import.meta.env.BASE_URL

export class FarawayUi {
  private readonly root: HTMLElement
  private mode: 'boot' | 'title' | 'hud' | 'pause' = 'boot'
  private lines: Line[] = []
  private lineIndex = 0
  private doneTalk: () => void = () => {}
  private captionTimer = 0
  talking = false

  constructor(root: HTMLElement, private readonly onPlay: () => void, private readonly onResume: () => void, private readonly onPause: () => void) {
    this.root = root
    this.root.innerHTML = `
      <div class="faraway-intro" role="status" aria-label="AETHRON studio">
        <div class="faraway-intro-content faraway-intro-aethron">
          <img class="faraway-intro-logo" src="${PUBLIC_ASSET_BASE}aethron-play.png" alt="" width="256" height="256"/>
          <div class="faraway-intro-brand"><span>AETHRON</span><small>studio</small></div>
        </div>
        <div class="faraway-intro-content faraway-intro-hobbies">
          <img class="faraway-intro-logo" src="${PUBLIC_ASSET_BASE}hobbies-ghost.jpg" alt="" width="256" height="256"/>
          <div class="faraway-intro-brand"><span>HOBBIES</span><small>games</small></div>
        </div>
      </div>
      <header class="faraway-hud" aria-live="polite"><div><div class="faraway-brand">FARAWAY</div><div class="faraway-online">Tək oyun</div></div><div class="faraway-progress"><span class="faraway-stars">0</span><span> / 10 ulduz</span></div><button class="faraway-pause-trigger" aria-label="Fasilə">Ⅱ</button></header>
      <button class="faraway-focus" aria-label="Obyektlə danış"></button>
      <div class="faraway-caption" aria-live="polite"></div>
      <div class="faraway-talk" aria-live="polite"><div class="faraway-talk-accent"></div><div class="faraway-speaker"></div><p class="faraway-line"></p><button class="faraway-next">Davam et <span>⏎</span></button></div>
      <section class="faraway-screen faraway-title"><div class="faraway-entry">${entryFormMarkup}</div></section>
      <section class="faraway-screen faraway-pause-screen" role="dialog" aria-modal="true" aria-labelledby="faraway-pause-title" aria-describedby="faraway-pause-subtitle">
        <div class="faraway-pause-card">
          <div class="faraway-pause-mark" aria-hidden="true"><span></span><span></span><span></span></div>
          <p class="faraway-overline">SƏYAHƏTƏ QISA FASİLƏ</p>
          <h2 id="faraway-pause-title">Fasilə</h2>
          <p class="faraway-pause-subtitle" id="faraway-pause-subtitle">Bulud dənizi səni gözləyir.</p>
          <button class="faraway-continue"><span>Oyuna qayıt</span><span aria-hidden="true">→</span></button>
          <button class="faraway-title-button">Başlanğıca qayıt</button>
          <div class="faraway-pause-hint"><kbd>ESC</kbd><span>oyuna qayıt</span></div>
        </div>
      </section>
      <div class="touch" aria-hidden="true"><div class="touch-stick"><i></i></div><button class="touch-btn touch-jump" data-touch="jump">Tullan</button><button class="touch-btn touch-sprint" data-touch="dash">Sürət</button><button class="touch-btn touch-sit" data-touch="sit">Otur</button><button class="touch-btn touch-lie" data-touch="lie">Uzan</button></div>
    `
    mountEntryAnimation(() => {
      this.onPlay()
      this.showIntro()
    })
    this.root.querySelector('.faraway-continue')!.addEventListener('click', () => this.onResume())
    this.root.querySelector('.faraway-title-button')!.addEventListener('click', () => this.root.dispatchEvent(new CustomEvent('faraway-title')))
    this.root.querySelector('.faraway-pause-trigger')!.addEventListener('click', () => this.onPause())
    this.root.querySelector('.faraway-next')!.addEventListener('click', () => this.advanceTalk())
    this.root.querySelector('.faraway-focus')!.addEventListener('click', () => this.root.dispatchEvent(new CustomEvent('faraway-interact')))
  }

  get name(): string { return this.root.querySelector<HTMLInputElement>('#faraway-name')!.value.trim().replace(/[{}\u0000-\u001f]/g, '').slice(0, 12) }
  setName(name: string): void { this.root.querySelector<HTMLInputElement>('#faraway-name')!.value = name }
  setProgress(count: number): void { this.root.querySelector('.faraway-stars')!.textContent = String(count) }
  setRoomStatus(status: 'idle' | 'connecting' | 'online' | 'full' | 'solo', count: number): void {
    const labels = {
      idle: 'Tək oyun',
      connecting: 'Birləşilir...',
      online: count > 1 ? `Onlayn · ${count} səyahətçi` : 'Onlayn · 1 səyahətçi',
      full: 'Təpə doludur',
      solo: 'Tək oyun',
    }
    const el = this.root.querySelector<HTMLElement>('.faraway-online')
    if (el) el.textContent = labels[status]
  }
  setBoot(): void { this.mode = 'boot'; this.root.querySelector('.faraway-screen')?.classList.add('is-visible') }
  showTitle(): void { this.mode = 'title'; this.talking = false; this.toggleScreens(); this.root.querySelector<HTMLInputElement>('#faraway-name')!.focus({ preventScroll: true }) }
  private showIntro(): void {
    const intro = this.root.querySelector<HTMLElement>('.faraway-intro')!
    const aethron = this.root.querySelector<HTMLElement>('.faraway-intro-aethron')!
    const hobbies = this.root.querySelector<HTMLElement>('.faraway-intro-hobbies')!
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    intro.classList.remove('is-leaving')
    intro.classList.add('is-visible')
    aethron.classList.remove('is-leaving')
    aethron.classList.add('is-active')
    hobbies.classList.remove('is-active', 'is-leaving')
    const aethronDuration = reducedMotion ? 350 : 2300
    const transitionDuration = reducedMotion ? 100 : 600
    const hobbiesDuration = reducedMotion ? 350 : 2100
    window.setTimeout(() => {
      aethron.classList.add('is-leaving')
      window.setTimeout(() => {
        aethron.classList.remove('is-active', 'is-leaving')
        hobbies.classList.add('is-active')
        window.setTimeout(() => {
          intro.classList.add('is-leaving')
          window.setTimeout(() => {
            intro.classList.remove('is-visible', 'is-leaving')
            hobbies.classList.remove('is-active')
            this.root.dispatchEvent(new CustomEvent('faraway-intro-finished'))
          }, reducedMotion ? 100 : 700)
        }, hobbiesDuration)
      }, transitionDuration)
    }, aethronDuration)
  }
  showHud(): void { this.mode = 'hud'; this.toggleScreens() }
  showPause(): void {
    this.mode = 'pause'
    this.toggleScreens()
    this.root.querySelector<HTMLButtonElement>('.faraway-continue')!.focus({ preventScroll: true })
  }
  private toggleScreens(): void {
    this.root.querySelector('.faraway-title')!.classList.toggle('is-visible', this.mode === 'title')
    this.root.querySelector('.faraway-pause-screen')!.classList.toggle('is-visible', this.mode === 'pause')
    this.root.querySelector('.faraway-hud')!.classList.toggle('is-visible', this.mode === 'hud' || this.mode === 'pause')
    this.root.querySelector('.faraway-focus')!.classList.remove('is-visible')
  }
  setFocus(target: Target | null): void {
    const el = this.root.querySelector<HTMLButtonElement>('.faraway-focus')!
    el.textContent = target ? `E  ·  ${TARGETS[target]} ilə danış` : ''
    el.classList.toggle('is-visible', this.mode === 'hud' && !!target && !this.talking)
  }
  openTalk(lines: Line[], done: () => void): void {
    this.lines = lines
    this.lineIndex = 0
    this.doneTalk = done
    this.talking = true
    this.root.querySelector('.faraway-talk')!.classList.add('is-visible')
    this.showLine()
    this.setFocus(null)
  }
  advanceTalk(): void {
    if (!this.talking) return
    this.lineIndex += 1
    if (this.lineIndex >= this.lines.length) {
      this.talking = false
      this.root.querySelector('.faraway-talk')!.classList.remove('is-visible')
      this.doneTalk()
      return
    }
    this.showLine()
  }
  private showLine(): void {
    const [speaker, text] = this.lines[this.lineIndex]
    this.root.querySelector('.faraway-speaker')!.textContent = SPEAKERS[speaker] ?? ''
    this.root.querySelector('.faraway-line')!.textContent = text
    this.root.querySelector('.faraway-next')!.innerHTML = this.lineIndex === this.lines.length - 1 ? 'Bitir <span>⏎</span>' : 'Davam et <span>⏎</span>'
  }
  caption(id: string): void {
    const el = this.root.querySelector('.faraway-caption')!
    el.textContent = CAPTIONS[id] ?? ''
    el.classList.add('is-visible')
    this.captionTimer = 6
  }
  frame(dt: number): void {
    if (this.captionTimer > 0) {
      this.captionTimer -= dt
      if (this.captionTimer <= 0) this.root.querySelector('.faraway-caption')!.classList.remove('is-visible')
    }
  }
}
