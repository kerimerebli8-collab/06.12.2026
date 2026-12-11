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
const MUSIC_TRACKS = [
  { title: 'Love Me Not', artist: 'Ravyn Lenae', file: 'music/love-me-not.mp3' },
  { title: 'Criminal', artist: 'Britney Spears', file: 'music/britney-criminal.mp3' },
  { title: 'Havana', artist: 'Camila Cabello', file: 'music/camila-havana.mp3' },
  { title: 'Love Nwantiti', artist: 'CKay', file: 'music/ckay-love-nwantiti.mp3' },
  { title: 'Say My Name', artist: 'David Guetta ft. Bebe Rexha & J Balvin', file: 'music/david-guetta-say-my-name.mp3' },
  { title: 'Woman', artist: 'Doja Cat', file: 'music/doja-cat-woman.mp3' },
  { title: 'One Dance', artist: 'Drake ft. Wizkid & Kyla', file: 'music/drake-one-dance.mp3' },
] as const

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export class FarawayUi {
  private readonly root: HTMLElement
  private mode: 'boot' | 'title' | 'hud' | 'pause' = 'boot'
  private lines: Line[] = []
  private lineIndex = 0
  private doneTalk: () => void = () => {}
  private captionTimer = 0
  private musicPlayer: HTMLAudioElement | null = null
  private musicVolume = 0.65
  private musicFadeTimer = 0
  private installPrompt: BeforeInstallPromptEvent | null = null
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
      <header class="faraway-hud" aria-live="polite"><div><div class="faraway-brand">FARAWAY</div><div class="faraway-online">Tək oyun</div></div><div class="faraway-hud-actions"><div class="faraway-posture" aria-live="polite"><span>AYAQLA</span><small>C otur · Z uzan · R çevir</small></div><div class="faraway-progress"><span class="faraway-stars">0</span><span> / 10 ulduz</span></div><button class="faraway-flip-trigger" type="button" aria-label="Ekranı tərsinə çevir" aria-pressed="false">↻</button><button class="faraway-pause-trigger" aria-label="Fasilə">Ⅱ</button></div></header>
      <aside class="faraway-music" aria-label="Musiqi pleyeri">
        <button class="faraway-music-toggle" type="button" aria-label="Musiqi siyahısını aç">♫</button>
        <div class="faraway-music-panel">
          <div class="faraway-music-now">
            <span class="faraway-music-label">İNDİ ÇALIR</span>
            <strong class="faraway-music-title"></strong>
            <small class="faraway-music-artist"></small>
          </div>
          <div class="faraway-music-progress-row">
            <span class="faraway-music-time">0:00</span>
            <input class="faraway-music-progress" type="range" min="0" max="100" value="0" aria-label="Mahnı vaxtı">
            <span class="faraway-music-duration">0:00</span>
          </div>
          <div class="faraway-music-controls">
            <button class="faraway-music-prev" type="button" aria-label="Əvvəlki mahnı">|‹</button>
            <button class="faraway-music-play" type="button" aria-label="Dəyişdir">▶</button>
            <button class="faraway-music-next" type="button" aria-label="Sonrakı mahnı">›|</button>
            <input class="faraway-music-volume" type="range" min="0" max="100" value="65" aria-label="Səs səviyyəsi">
          </div>
        </div>
      </aside>
      <button class="faraway-focus" aria-label="Obyektlə danış"></button>
      <div class="faraway-caption" aria-live="polite"></div>
      <div class="faraway-talk" aria-live="polite">
        <div class="faraway-talk-accent"></div>
        <div class="faraway-speaker"></div>
        <p class="faraway-line"></p>
        <div class="faraway-rose-links" aria-label="AETHRON sosial hesabları">
          <a href="https://www.youtube.com/@AETHRON-KE21" target="_blank" rel="noopener noreferrer" aria-label="YouTube" title="YouTube">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8Z"/><path class="faraway-social-cutout" d="m9.6 15.6 6.3-3.6-6.3-3.6v7.2Z"/></svg>
          </a>
          <a href="https://x.com/AETHRON" target="_blank" rel="noopener noreferrer" aria-label="Twitter X" title="Twitter / X">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.3 22H3.1l7.4-8.5L2.8 2h6.5l4.4 5.8L18.9 2Zm-1.1 17.9h1.7L8.3 4H6.5l11.3 15.9Z"/></svg>
          </a>
          <a href="https://discord.com/channels/1578038059642003588/1578039008355688499" target="_blank" rel="noopener noreferrer" aria-label="Discord" title="Discord">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.3 4.7A19 19 0 0 0 15.6 3l-.6 1.2a17 17 0 0 0-6 0L8.4 3a19 19 0 0 0-4.7 1.7A20 20 0 0 0 1 18.1a19 19 0 0 0 5.8 3l1.2-1.9-1.8-.9.4-.3c3.5 1.6 7.3 1.6 10.8 0l.4.3-1.8.9 1.2 1.9a19 19 0 0 0 5.8-3 20 20 0 0 0-2.7-13.4ZM8.2 15.3c-1.1 0-2-.9-2-2.1s.9-2.1 2-2.1 2 1 2 2.1-.9 2.1-2 2.1Zm7.6 0c-1.1 0-2-.9-2-2.1s.9-2.1 2-2.1 2 1 2 2.1-.9 2.1-2 2.1Z"/></svg>
          </a>
          <a href="https://www.tiktok.com/@AETHRON" target="_blank" rel="noopener noreferrer" aria-label="TikTok" title="TikTok">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.7 2c.3 2.2 1.5 3.7 3.7 4.1v3.2a7.7 7.7 0 0 1-3.7-1v6.4a6.3 6.3 0 1 1-5.4-6.2v3.3a3 3 0 1 0 2.1 2.9V2h3.3Z"/></svg>
          </a>
        </div>
        <button class="faraway-next">Davam et <span>⏎</span></button>
      </div>
      <section class="faraway-screen faraway-title"><div class="faraway-entry">
        <div class="faraway-mobile-welcome"><p>AETHRON STUDIO × HOBBIES GAMES</p><h1>FARAWAY</h1><span>Buludların üstündə sakit bir səyahət.</span></div>
        ${entryFormMarkup}
        <button class="faraway-mobile-start" type="button">Oyuna başla <span>→</span></button>
      </div></section>
      <section class="faraway-screen faraway-pause-screen" role="dialog" aria-modal="true" aria-labelledby="faraway-pause-title" aria-describedby="faraway-pause-subtitle">
        <div class="faraway-pause-card">
          <div class="faraway-pause-mark" aria-hidden="true"><span></span><span></span><span></span></div>
          <p class="faraway-overline">SƏYAHƏTƏ QISA FASİLƏ</p>
          <h2 id="faraway-pause-title">Fasilə</h2>
          <p class="faraway-pause-subtitle" id="faraway-pause-subtitle">Bulud dənizi səni gözləyir.</p>
          <button class="faraway-continue"><span>Oyuna qayıt</span><span aria-hidden="true">→</span></button>
          <button class="faraway-install-button" type="button" hidden><span>Tətbiqi yüklə</span><span aria-hidden="true">↓</span></button>
          <p class="faraway-install-status" aria-live="polite"></p>
          <button class="faraway-title-button">Başlanğıca qayıt</button>
          <div class="faraway-pause-hint"><kbd>ESC</kbd><span>oyuna qayıt</span></div>
        </div>
      </section>
      <div class="touch" aria-hidden="true"><div class="touch-stick"><i></i></div><button class="touch-btn touch-jump" data-touch="jump">Tullan</button><button class="touch-btn touch-sprint" data-touch="sprint">Qaç</button></div>
    `
    mountEntryAnimation(() => {
      this.onPlay()
      this.showIntro()
      void this.startMusic()
    })
    this.root.querySelector('.faraway-continue')!.addEventListener('click', () => this.onResume())
    this.root.querySelector('.faraway-title-button')!.addEventListener('click', () => this.root.dispatchEvent(new CustomEvent('faraway-title')))
    this.root.querySelector('.faraway-pause-trigger')!.addEventListener('click', () => this.onPause())
    this.root.querySelector<HTMLButtonElement>('.faraway-flip-trigger')!.addEventListener('click', () => {
      this.toggleScreenFlip()
    })
    this.root.querySelector('.faraway-next')!.addEventListener('click', () => this.advanceTalk())
    this.root.querySelector('.faraway-focus')!.addEventListener('click', () => this.root.dispatchEvent(new CustomEvent('faraway-interact')))
    this.root.querySelector<HTMLButtonElement>('.faraway-install-button')!.addEventListener('click', () => void this.installApp())
    window.addEventListener('keydown', event => {
      if (event.code === 'Escape') this.showInstallButton()
    })
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault()
      this.installPrompt = event as BeforeInstallPromptEvent
    })
    window.addEventListener('appinstalled', () => {
      this.installPrompt = null
      this.root.querySelector<HTMLButtonElement>('.faraway-install-button')!.hidden = true
      this.root.querySelector<HTMLElement>('.faraway-install-status')!.textContent = 'Tətbiq quraşdırıldı.'
    })
    this.setupMusic()
  }

  get name(): string { return this.root.querySelector<HTMLInputElement>('#faraway-name')!.value.trim().replace(/[{}\u0000-\u001f]/g, '').slice(0, 12) }
  setName(name: string): void { this.root.querySelector<HTMLInputElement>('#faraway-name')!.value = name }
  setProgress(count: number): void { this.root.querySelector('.faraway-stars')!.textContent = String(count) }
  toggleScreenFlip(): void {
    const flipped = document.body.classList.toggle('faraway-screen-flipped')
    const button = this.root.querySelector<HTMLButtonElement>('.faraway-flip-trigger')!
    button.setAttribute('aria-pressed', String(flipped))
    button.setAttribute('aria-label', flipped ? 'Ekranı düz vəziyyətə qaytar' : 'Ekranı tərsinə çevir')
  }
  setPosture(posture: 'standing' | 'sitting' | 'lying'): void {
    const el = this.root.querySelector<HTMLElement>('.faraway-posture')!
    const labels = { standing: 'AYAQLA', sitting: 'OTURUR', lying: 'UZANIR' } as const
    el.querySelector('span')!.textContent = labels[posture]
  }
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
  private showInstallButton(): void {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true
    if (standalone) return
    this.root.querySelector<HTMLButtonElement>('.faraway-install-button')!.hidden = false
  }
  private async installApp(): Promise<void> {
    const button = this.root.querySelector<HTMLButtonElement>('.faraway-install-button')!
    const status = this.root.querySelector<HTMLElement>('.faraway-install-status')!
    if (!this.installPrompt) {
      status.textContent = 'Brauzerin menyusundan “Tətbiqi yüklə” seçimini istifadə et.'
      return
    }
    button.disabled = true
    status.textContent = 'Quraşdırma sorğusu açılır...'
    try {
      await this.installPrompt.prompt()
      const choice = await this.installPrompt.userChoice
      this.installPrompt = null
      if (choice.outcome === 'accepted') {
        status.textContent = 'Tətbiq quraşdırılır...'
        button.hidden = true
      } else {
        status.textContent = 'Quraşdırma ləğv edildi.'
        button.disabled = false
      }
    } catch (error) {
      console.error('Tətbiq quraşdırıla bilmədi:', error)
      status.textContent = 'Quraşdırma açıla bilmədi. Brauzerin menyusundan “Tətbiqi yüklə” seç.'
      button.disabled = false
    }
  }
  private toggleScreens(): void {
    this.root.querySelector('.faraway-title')!.classList.toggle('is-visible', this.mode === 'title')
    this.root.querySelector('.faraway-pause-screen')!.classList.toggle('is-visible', this.mode === 'pause')
    this.root.querySelector('.faraway-hud')!.classList.toggle('is-visible', this.mode === 'hud' || this.mode === 'pause')
    this.root.querySelector('.faraway-music')!.classList.toggle('is-visible', this.mode === 'hud' || this.mode === 'pause')
    this.root.querySelector('.touch')!.classList.toggle('is-visible', this.mode === 'hud' && !this.talking)
    this.root.querySelector('.faraway-focus')!.classList.remove('is-visible')
  }
  setFocus(target: Target | null): void {
    const el = this.root.querySelector<HTMLButtonElement>('.faraway-focus')!
    el.textContent = target ? `E  ·  ${TARGETS[target]} ilə danış` : ''
    el.classList.toggle('is-visible', this.mode === 'hud' && !!target && !this.talking)
  }
  openTalk(lines: Line[], done: () => void, target?: Target): void {
    this.lines = lines
    this.lineIndex = 0
    this.doneTalk = done
    this.talking = true
    this.root.querySelector('.faraway-talk')!.classList.add('is-visible')
    this.root.querySelector('.faraway-rose-links')!.classList.toggle('is-visible', target === 'rose')
    this.root.querySelector('.touch')!.classList.remove('is-visible')
    this.showLine()
    this.setFocus(null)
  }
  advanceTalk(): void {
    if (!this.talking) return
    this.lineIndex += 1
    if (this.lineIndex >= this.lines.length) {
      this.talking = false
      this.root.querySelector('.faraway-talk')!.classList.remove('is-visible')
      this.root.querySelector('.faraway-rose-links')!.classList.remove('is-visible')
      this.root.querySelector('.touch')!.classList.toggle('is-visible', this.mode === 'hud')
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

  async startMusic(): Promise<void> {
    const player = this.musicPlayer
    if (!player) return
    try {
      await player.play()
      window.clearInterval(this.musicFadeTimer)
      const target = this.musicVolume
      player.volume = 0
      this.musicFadeTimer = window.setInterval(() => {
        player.volume = Math.min(target, player.volume + target / 40)
        if (player.volume >= target) window.clearInterval(this.musicFadeTimer)
      }, 50)
    } catch {
      // The browser can deny autoplay; the visible play button remains available.
    }
  }

  private setupMusic(): void {
    const player = document.createElement('audio')
    let trackIndex = 0
    const title = this.root.querySelector<HTMLElement>('.faraway-music-title')!
    const artist = this.root.querySelector<HTMLElement>('.faraway-music-artist')!
    const play = this.root.querySelector<HTMLButtonElement>('.faraway-music-play')!
    const progress = this.root.querySelector<HTMLInputElement>('.faraway-music-progress')!
    const volume = this.root.querySelector<HTMLInputElement>('.faraway-music-volume')!
    const time = this.root.querySelector<HTMLElement>('.faraway-music-time')!
    const duration = this.root.querySelector<HTMLElement>('.faraway-music-duration')!
    player.preload = 'metadata'
    this.musicPlayer = player
    this.musicVolume = Number(volume.value) / 100
    player.volume = 0

    const formatTime = (seconds: number): string => {
      if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
      const minutes = Math.floor(seconds / 60)
      return `${minutes}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`
    }
    const loadTrack = (index: number): void => {
      trackIndex = (index + MUSIC_TRACKS.length) % MUSIC_TRACKS.length
      const track = MUSIC_TRACKS[trackIndex]
      title.textContent = track.title
      artist.textContent = track.artist
      player.src = `${PUBLIC_ASSET_BASE}${track.file}`
      player.load()
      progress.value = '0'
      time.textContent = '0:00'
      duration.textContent = '0:00'
    }
    const togglePlay = async (): Promise<void> => {
      if (player.paused) {
        try { await player.play(); play.textContent = 'Ⅱ'; play.setAttribute('aria-label', 'Mahnını dayandır') }
        catch { play.textContent = '▶'; play.setAttribute('aria-label', 'Mahnını çal') }
      } else {
        player.pause()
        play.textContent = '▶'
        play.setAttribute('aria-label', 'Mahnını çal')
      }
    }
    const changeTrack = (delta: number): void => {
      const wasPlaying = !player.paused
      loadTrack(trackIndex + delta)
      if (wasPlaying) void player.play().catch(() => undefined)
    }

    loadTrack(0)
    play.addEventListener('click', () => void togglePlay())
    this.root.querySelector('.faraway-music-prev')!.addEventListener('click', () => changeTrack(-1))
    this.root.querySelector('.faraway-music-next')!.addEventListener('click', () => changeTrack(1))
    this.root.querySelector('.faraway-music-toggle')!.addEventListener('click', () => {
      this.root.querySelector('.faraway-music')!.classList.toggle('is-expanded')
    })
    volume.addEventListener('input', () => {
      this.musicVolume = Number(volume.value) / 100
      player.volume = this.musicVolume
    })
    progress.addEventListener('input', () => {
      if (Number.isFinite(player.duration)) player.currentTime = Number(progress.value) / 100 * player.duration
    })
    player.addEventListener('play', () => { play.textContent = 'Ⅱ'; play.setAttribute('aria-label', 'Mahnını dayandır') })
    player.addEventListener('pause', () => { play.textContent = '▶'; play.setAttribute('aria-label', 'Mahnını çal') })
    player.addEventListener('loadedmetadata', () => { duration.textContent = formatTime(player.duration) })
    player.addEventListener('timeupdate', () => {
      progress.value = String(player.duration ? player.currentTime / player.duration * 100 : 0)
      time.textContent = formatTime(player.currentTime)
    })
    player.addEventListener('ended', () => changeTrack(1))
  }
}
