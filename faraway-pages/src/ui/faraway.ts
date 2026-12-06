import type { Line, Target } from '../game/story'

const TARGETS: Record<Target, string> = {
  plane: 'təyyarə', hat: 'daş şəkli', sprout: 'zoğ', fox: 'tülkü', rose: 'qızılgül',
  sheep: 'qoyun', box: 'qutu', tapir: 'tapir', shoebill: 'baltaçı quşu', guardian: 'Qoruyucu',
}
const SPEAKERS: Record<string, string> = { fox: 'Tülkü', rose: 'Qızılgül', sheep: 'Qoyun', tapir: 'Tapir', shoebill: 'Baltaçı quşu', you: 'Sən' }
const CAPTIONS: Record<string, string> = {
  ruin: 'Qoruyucu bulud dənizinin kənarında səssizcə oturur.',
  critter: 'Otların arasında kimsə tərpəndi.',
  edge: 'Külək təpənin kənarında yumşaqca əsir.',
  arrive: 'Bu gün heç yerə tələsmirsən.',
}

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
      <header class="faraway-hud" aria-live="polite"><div><div class="faraway-brand">FARAWAY</div><div class="faraway-online">Tək oyun</div></div><div class="faraway-progress"><span class="faraway-stars">0</span><span> / 10 ulduz</span></div><button class="faraway-pause" aria-label="Fasilə">Ⅱ</button></header>
      <button class="faraway-focus" aria-label="Obyektlə danış"></button>
      <div class="faraway-caption" aria-live="polite"></div>
      <div class="faraway-talk" aria-live="polite"><div class="faraway-speaker"></div><p class="faraway-line"></p><button class="faraway-next">Davam et <span>⏎</span></button></div>
      <section class="faraway-screen faraway-title"><div class="faraway-title-card"><p class="faraway-overline">SƏSSİZ KƏŞFİYYAT OYUNU</p><h1>FARAWAY</h1><p class="faraway-subtitle">Bulud dənizinin üstündəki təpədə zaman yavaşlayır.</p><label class="faraway-name-label" for="faraway-name">Səyahətçinin adı</label><input id="faraway-name" maxlength="12" autocomplete="nickname" placeholder="Adın"/><button class="faraway-start">Təpəyə qalx</button><p class="faraway-controls">W A S D — gəzmək · Siçan — baxmaq · E — söhbət · Esc — fasilə</p></div></section>
      <section class="faraway-screen faraway-pause"><div class="faraway-title-card"><p class="faraway-overline">KÜLƏK GÖZLƏYİR</p><h2>Fasilə</h2><button class="faraway-continue">Davam et</button><button class="faraway-title-button">Başlığa qayıt</button></div></section>
      <div class="touch" aria-hidden="true"><div class="touch-stick"><i></i></div><button data-touch="jump">Tullan</button><button data-touch="dash">Sürət</button></div>
    `
    this.root.querySelector('.faraway-start')!.addEventListener('click', () => this.onPlay())
    this.root.querySelector('.faraway-continue')!.addEventListener('click', () => this.onResume())
    this.root.querySelector('.faraway-title-button')!.addEventListener('click', () => this.root.dispatchEvent(new CustomEvent('faraway-title')))
    this.root.querySelector('.faraway-pause')!.addEventListener('click', () => this.onPause())
    this.root.querySelector('.faraway-next')!.addEventListener('click', () => this.advanceTalk())
    this.root.querySelector('.faraway-focus')!.addEventListener('click', () => this.root.dispatchEvent(new CustomEvent('faraway-interact')))
    this.root.querySelector<HTMLInputElement>('#faraway-name')!.addEventListener('keydown', e => { if (e.key === 'Enter') this.root.querySelector<HTMLButtonElement>('.faraway-start')!.click() })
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
  showHud(): void { this.mode = 'hud'; this.toggleScreens() }
  showPause(): void { this.mode = 'pause'; this.toggleScreens() }
  private toggleScreens(): void {
    this.root.querySelector('.faraway-title')!.classList.toggle('is-visible', this.mode === 'title')
    this.root.querySelector('.faraway-screen.faraway-pause')!.classList.toggle('is-visible', this.mode === 'pause')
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
