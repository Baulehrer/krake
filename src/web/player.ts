/** Schlanker Wrapper um den YouTube-IFrame-Player (youtube-nocookie). */

export interface PlayerEreignisse {
  ende(): void
  fehler(code: number): void
  zustand(spielt: boolean): void
  bereit(): void
}

let apiLaden: Promise<void> | null = null
function ladeApi(): Promise<void> {
  if ((window as any).YT?.Player) return Promise.resolve()
  apiLaden ??= new Promise((resolve, reject) => {
    const vorher = (window as any).onYouTubeIframeAPIReady
    ;(window as any).onYouTubeIframeAPIReady = () => { vorher?.(); resolve() }
    const s = document.createElement("script")
    s.src = "https://www.youtube.com/iframe_api"
    s.onerror = () => reject(new Error("YouTube-Player konnte nicht geladen werden"))
    document.head.appendChild(s)
  })
  return apiLaden
}

export class Player {
  private p: YT.Player | null = null
  private bereit: Promise<void> | null = null
  private wartet: string | null = null
  lautstaerke = 80
  /** Ausgleich in dB (aus YouTubes loudness_db) */
  ausgleichDb = 0

  constructor(private elementId: string, private e: PlayerEreignisse) {}

  init(): Promise<void> {
    this.bereit ??= ladeApi().then(() => new Promise<void>((resolve) => {
      this.p = new YT.Player(this.elementId, {
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        playerVars: { autoplay: 1, cc_load_policy: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, modestbranding: 1, playsinline: 1, rel: 0, origin: location.origin.startsWith("http") ? location.origin : undefined } as YT.PlayerVars,
        events: {
          onReady: () => {
            this.setzeLautstaerke(this.lautstaerke)
            this.e.bereit()
            resolve()
            if (this.wartet) this.lade(this.wartet)
          },
          onStateChange: (ev) => {
            if (ev.data === YT.PlayerState.ENDED) this.e.ende()
            if (ev.data === YT.PlayerState.PLAYING) {
              this.e.zustand(true)
              // automatische Untertitel („[Music]“) stören über dem Musikvideo
              try { (this.p as any)?.unloadModule?.("captions"); (this.p as any)?.unloadModule?.("cc") } catch {}
            }
            if (ev.data === YT.PlayerState.PAUSED) this.e.zustand(false)
          },
          onError: (ev) => this.e.fehler(ev.data as number),
        },
      })
    }))
    return this.bereit
  }

  lade(videoId: string): void {
    if (!this.p?.loadVideoById) { this.wartet = videoId; void this.init(); return }
    this.wartet = null
    this.p.loadVideoById(videoId)
    this.setzeLautstaerke(this.lautstaerke)
  }

  spielen(): void { this.p?.playVideo?.() }
  pause(): void { this.p?.pauseVideo?.() }
  springe(s: number): void { this.p?.seekTo?.(s, true) }
  zeit(): number { return this.p?.getCurrentTime?.() ?? 0 }
  dauer(): number { return this.p?.getDuration?.() ?? 0 }
  spielt(): boolean { return this.p?.getPlayerState?.() === YT.PlayerState.PLAYING }

  setzeLautstaerke(v: number): void {
    this.lautstaerke = Math.max(0, Math.min(100, v))
    const faktor = Math.pow(10, -Math.max(0, this.ausgleichDb) / 20)
    this.p?.setVolume?.(Math.round(this.lautstaerke * faktor))
  }
}
