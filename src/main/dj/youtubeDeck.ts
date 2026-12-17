/**
 * AIHub DJ — YouTube decks that sound and look like local ones.
 *
 * An embed inside the DJ page keeps its audio locked in YouTube's
 * cross-origin frame, out of reach of Web Audio. Here each YouTube deck gets
 * its own hidden window instead: a blank wrapper page that frames the
 * ordinary embed player. The DJ page captures that window like a tab
 * (`getMediaSourceId` → getUserMedia), so the song's audio runs through the
 * deck's EQ, effects, stems, meters and waveform, and its picture can be
 * shown on the console's video monitor.
 *
 * The player window itself is muted once the capture is live, so nothing is
 * heard twice. Commands and state go straight to the embed's own <video>
 * element and player API — exact position, any tempo, key lock — instead of
 * the coarse postMessage protocol an iframe embed allows.
 *
 * Every player belongs to the webContents that asked for it and is closed
 * with it. Only an 11-character YouTube video id ever reaches the window.
 */
import { BrowserWindow, WebContentsView, ipcMain, type WebContents, type WebFrameMain } from 'electron'
import { DECK_CLEAN_CSS } from './deckCss'
import { nativeBounds, type Bounds } from './nativeVideo'

/**
 * A deck's player, or its scan player: a second, silent copy of the same
 * video run at 4× so the DJ page can draw the whole waveform ahead of time.
 */
export type YtDeckId = 'A' | 'B' | 'C' | 'D' | 'A-scan' | 'B-scan' | 'C-scan' | 'D-scan' | 'F-scan'

export interface YtDeckState {
  ready: boolean
  t: number
  d: number
  paused: boolean
  ended: boolean
  /** YouTube player state: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued. */
  state: number
  ad: boolean
  error: string | null
  /** YouTube's internal playback failure code (e.g. a rejected stream), with no message shown. */
  failed: string | null
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const READY_TIMEOUT_MS = 20000
const ALLOWED_FRAME_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|google\.com|googlevideo\.com|ytimg\.com)$/

const WRAPPER = '<!doctype html><html><head><meta charset="utf-8"><title>AIHub DJ deck</title></head>' +
  '<body style="margin:0;background:#000;overflow:hidden">' +
  '<iframe id="f" allow="autoplay; encrypted-media" style="border:0;width:100vw;height:100vh"></iframe>' +
  '</body></html>'

/**
 * Where a player lives. Deck players are views inside the DJ's own window,
 * hidden until a video area on the page asks for them (see `show`): shown
 * directly, YouTube draws at its own rate — 25 fps measured, where capturing a
 * hidden player into the page managed 4–14. Scan players only feed the waveform
 * reader, so they stay hidden windows.
 */
interface Host {
  wc: WebContents
  dead(): boolean
  destroy(): void
  /** Put the picture exactly here in the window (window units), or hide it. */
  show(b: Bounds | null): void
}

interface Player {
  host: Host
  videoId: string | null
  /** Bumped per load so a slow ready-wait for an old video gives up. */
  gen: number
  /** The video monitor is watching this player (see videoJs). */
  showVideo: boolean
}

const players = new Map<string, Player>()
/** Deck players are created at HD size once and never resized: resizing a
    live player left the video drawn at its old size in a corner of the capture
    (the mixer video filled ~1/4 of its frame). With the stage blur gone, a
    hidden HD player plays at 1.00x (measured 2026-10-12). */
const DECK = { w: 1280, h: 720 }
const keyOf = (owner: WebContents, deck: YtDeckId) => `${owner.id}:${deck}`

function validDeck(d: unknown): d is YtDeckId {
  // F-scan: the AI DJ's fact scanner, separate from the waveform scanners so
  // it never collides with a 4-deck layout's C/D scans.
  return typeof d === 'string' && /^([ABCD](-scan)?|F-scan)$/.test(d)
}

/** A scan player only feeds the waveform reader: smallest picture, so YouTube streams the lightest video. */
const isScan = (d: YtDeckId) => d.endsWith('-scan')

function frameOf(p: Player): WebFrameMain | null {
  if (p.host.dead()) return null
  return p.host.wc.mainFrame.frames[0] ?? null
}

/** Every script run in the embed is a synchronous one-liner; anything slower is a hung frame. */
const IN_FRAME_TIMEOUT_MS = 3000

async function inFrame<T>(p: Player, code: string): Promise<T | null> {
  const f = frameOf(p)
  if (!f) return null
  // executeJavaScript on a frame that YouTube swapped or detached can stay
  // pending forever. The renderer polls one request at a time, so a single
  // hung call froze that deck's state for good: it showed "playing" long past
  // the song's end and Automix waited on it in silence.
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), IN_FRAME_TIMEOUT_MS) })
  try {
    return await Promise.race([f.executeJavaScript(code) as Promise<T>, timeout])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Players still being created, so two loads at once share one instead of leaking a second. */
const creating = new Map<string, Promise<Player>>()

function ensurePlayer(owner: WebContents, deck: YtDeckId): Promise<Player> {
  const key = keyOf(owner, deck)
  const existing = players.get(key)
  if (existing && !existing.host.dead()) return Promise.resolve(existing)
  const pending = creating.get(key)
  if (pending) return pending
  // Automix preloading, the waveform scan and a click could all ask for the
  // same deck at once; each used to build its own hidden YouTube player, and
  // the extras were never closed — they kept streaming and decoding video in
  // the background until the app ground to a halt.
  const job = createPlayer(owner, deck, key).finally(() => creating.delete(key))
  creating.set(key, job)
  return job
}

async function createPlayer(owner: WebContents, deck: YtDeckId, key: string): Promise<Player> {

  const webPreferences = {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    // The deck starts on the DJ's command, not on a click inside the window.
    autoplayPolicy: 'no-user-gesture-required' as const,
    // A hidden player must keep full-rate timers and media while it plays.
    backgroundThrottling: false,
  }
  const ownerWin = BrowserWindow.fromWebContents(owner)
  const host: Host = !isScan(deck) && ownerWin ? viewHost(ownerWin, webPreferences) : windowHost(deck, webPreferences)
  const wc = host.wc
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', e => e.preventDefault())
  wc.on('will-frame-navigate', e => {
    if (e.isMainFrame) { e.preventDefault(); return }
    try {
      if (!ALLOWED_FRAME_HOSTS.test(new URL(e.url).hostname)) e.preventDefault()
    } catch { e.preventDefault() }
  })
  // Silent until the DJ page reports a working capture (or asks for sound as a fallback).
  wc.setAudioMuted(true)
  try {
    await wc.loadURL(`data:text/html;base64,${Buffer.from(WRAPPER).toString('base64')}`)
  } catch (err) {
    host.destroy()
    throw err
  }

  const player: Player = { host, videoId: null, gen: 0, showVideo: false }
  players.set(key, player)
  wc.once('destroyed', () => { if (players.get(key) === player) players.delete(key) })
  return player
}

/** A deck player: a view in the DJ's window, hidden until shown over a video area. */
function viewHost(win: BrowserWindow, webPreferences: Electron.WebPreferences): Host {
  const view = new WebContentsView({ webPreferences })
  view.setBackgroundColor('#000000')
  // Hidden at HD size: the capture (the fallback picture while it is hidden)
  // keeps a full frame instead of a corner of a resized one.
  view.setBounds({ x: 0, y: 0, width: DECK.w, height: DECK.h })
  view.setVisible(false)
  win.contentView.addChildView(view)
  let shown = false
  return {
    wc: view.webContents,
    dead: () => view.webContents.isDestroyed() || win.isDestroyed(),
    destroy: () => {
      if (!win.isDestroyed()) try { win.contentView.removeChildView(view) } catch { /* already gone */ }
      if (!view.webContents.isDestroyed()) view.webContents.close()
    },
    show: b => {
      if (win.isDestroyed() || view.webContents.isDestroyed()) return
      if (b) {
        // Re-adding raises it above any tab view added since.
        if (!shown) win.contentView.addChildView(view)
        view.setBounds(b)
        view.setVisible(true)
        shown = true
      } else if (shown) {
        view.setVisible(false)
        view.setBounds({ x: 0, y: 0, width: DECK.w, height: DECK.h })
        shown = false
      }
    },
  }
}

/** A scan player (or a deck with no window to live in): a hidden window, never shown. */
function windowHost(deck: YtDeckId, webPreferences: Electron.WebPreferences): Host {
  const win = new BrowserWindow({
    show: false,
    width: isScan(deck) ? 256 : DECK.w,
    height: isScan(deck) ? 144 : DECK.h,
    // Exact 16:9 content: a frame-sized window letterboxed the picture.
    useContentSize: true,
    skipTaskbar: true,
    focusable: false,
    title: `AIHub DJ deck ${deck}`,
    webPreferences,
  })
  return {
    wc: win.webContents,
    dead: () => win.isDestroyed(),
    destroy: () => { if (!win.isDestroyed()) win.destroy() },
    show: () => { /* never shown */ },
  }
}

function closeOwner(ownerId: number): void {
  for (const [k, p] of players) {
    if (!k.startsWith(`${ownerId}:`)) continue
    players.delete(k)
    p.host.destroy()
  }
}

const STATE_JS = `(() => {
  const p = document.getElementById('movie_player')
  const v = document.querySelector('video')
  const err = document.querySelector('.ytp-error')
  const errShown = !!(err && err.offsetParent !== null)
  const ready = !!(p && typeof p.getPlayerState === 'function' && v)
  let d = 0
  try { d = (p && p.getDuration && p.getDuration()) || 0 } catch {}
  let failed = null
  try { const vd = p && p.getVideoData && p.getVideoData(); failed = (vd && vd.errorCode) || null } catch {}
  if (!d && v && isFinite(v.duration)) d = v.duration
  return {
    ready,
    t: v ? v.currentTime : 0,
    d,
    paused: v ? v.paused : true,
    ended: v ? v.ended : false,
    state: ready ? p.getPlayerState() : -1,
    ad: !!(p && p.classList && p.classList.contains('ad-showing')),
    failed: failed ? String(failed).slice(0, 80) : null,
    error: errShown ? ((err.innerText || 'This YouTube video could not be played').split('\\n').filter(Boolean)[0] || '').slice(0, 160) : null,
  }
})()`

/**
 * Keep the DJ's tempo and key-lock on the <video>: YouTube's player resets
 * playbackRate on its own events (ads, quality switches), so a listener puts
 * the DJ's value back whenever it drifts.
 */
const INSTALL_JS = `(() => {
  const v = document.querySelector('video')
  if (!v) return false
  if (!document.getElementById('aihub-dj-clean')) {
    // The picture goes to the DJ's video monitor (see deckCss.ts).
    const css = document.createElement('style')
    css.id = 'aihub-dj-clean'
    css.textContent = ${JSON.stringify(DECK_CLEAN_CSS)}
    document.head.appendChild(css)
  }
  if (!window.__aihubDj) {
    window.__aihubDj = { rate: 1, keyLock: false }
    v.addEventListener('ratechange', () => {
      const want = window.__aihubDj.rate
      if (Math.abs(v.playbackRate - want) > 0.0005) v.playbackRate = want
    })
  }
  v.preservesPitch = window.__aihubDj.keyLock
  return true
})()`

/**
 * Show or hide the player's picture. A hidden window's <video> still has to
 * present every frame, and while the DJ console was busy drawing, those
 * presents queued up behind it in the GPU process: the players stalled with
 * data in hand (measured 0.66× speed with one deck, 0.33× with two) and the
 * music stuttered. With the picture hidden the same players run at exactly
 * 1× (4× for a scan) — so a player only shows its video while the video
 * monitor is actually watching it.
 */
const videoJs = (show: boolean) => `(() => {
  let s = document.getElementById('aihub-dj-novideo')
  if (${show}) { if (s) s.remove(); return true }
  if (!s) {
    s = document.createElement('style')
    s.id = 'aihub-dj-novideo'
    s.textContent = 'video{visibility:hidden!important}'
    document.head.appendChild(s)
  }
  return true
})()`

async function waitReady(p: Player, gen: number): Promise<YtDeckState | null> {
  const until = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < until && p.gen === gen && !p.host.dead()) {
    const s = await inFrame<YtDeckState>(p, STATE_JS)
    if (s?.error) return s
    if (s?.ready) {
      await inFrame(p, INSTALL_JS)
      await inFrame(p, videoJs(p.showVideo))
      return s
    }
    await new Promise(r => setTimeout(r, 200))
  }
  return null
}

type Command = 'play' | 'pause' | 'seek' | 'rate' | 'keyLock' | 'volume' | 'audible'

function commandJs(cmd: Command, value: unknown): string | null {
  const n = Number(value)
  switch (cmd) {
    case 'play': return `document.getElementById('movie_player')?.playVideo()`
    case 'pause': return `document.getElementById('movie_player')?.pauseVideo()`
    case 'seek':
      if (!Number.isFinite(n) || n < 0) return null
      return `document.getElementById('movie_player')?.seekTo(${n}, true)`
    case 'rate': {
      if (!Number.isFinite(n)) return null
      const r = Math.min(4, Math.max(0.25, n))
      return `(() => { const v = document.querySelector('video'); if (window.__aihubDj) window.__aihubDj.rate = ${r}; if (v) v.playbackRate = ${r} })()`
    }
    case 'keyLock': {
      const on = value === true
      return `(() => { const v = document.querySelector('video'); if (window.__aihubDj) window.__aihubDj.keyLock = ${on}; if (v) v.preservesPitch = ${on} })()`
    }
    case 'volume': {
      if (!Number.isFinite(n)) return null
      const vol = Math.round(Math.min(1, Math.max(0, n)) * 100)
      return `(() => { const p = document.getElementById('movie_player'); if (p) { p.unMute(); p.setVolume(${vol}) } })()`
    }
    default: return null
  }
}

export function registerYouTubeDeckIpc(): void {
  const owned = new Set<number>()
  const own = (wc: WebContents) => {
    if (owned.has(wc.id)) return
    owned.add(wc.id)
    const id = wc.id
    wc.once('destroyed', () => { owned.delete(id); closeOwner(id) })
  }

  ipcMain.handle('dj:yt:load', async (e, deck: unknown, videoId: unknown) => {
    if (!validDeck(deck) || typeof videoId !== 'string' || !VIDEO_ID.test(videoId)) return { ok: false, error: 'Not a YouTube video' }
    own(e.sender)
    const p = await ensurePlayer(e.sender, deck)
    const gen = ++p.gen
    p.videoId = videoId
    const url = `https://www.youtube.com/embed/${videoId}?enablejsapi=1&controls=0&disablekb=1&rel=0&playsinline=1&iv_load_policy=3&fs=0`
    try {
      await p.host.wc.executeJavaScript(`document.getElementById('f').src = ${JSON.stringify(url)}`)
    } catch {
      return { ok: false, error: 'The YouTube player could not start' }
    }
    // Let the old frame go before polling, or its state would answer for the new one.
    await new Promise(r => setTimeout(r, 300))
    const s = await waitReady(p, gen)
    if (gen !== p.gen) return { ok: false, error: 'superseded' }
    if (!s) return { ok: false, error: 'YouTube did not answer — check the connection' }
    if (s.error) return { ok: false, error: s.error, state: s }
    return { ok: true, state: s }
  })

  /** A capture id for this deck's window, usable once by the asking page with getUserMedia. */
  ipcMain.handle('dj:yt:streamId', async (e, deck: unknown) => {
    if (!validDeck(deck)) return null
    const p = players.get(keyOf(e.sender, deck))
    if (!p || p.host.dead()) return null
    try { return p.host.wc.getMediaSourceId(e.sender) } catch { return null }
  })

  ipcMain.handle('dj:yt:state', async (e, deck: unknown) => {
    if (!validDeck(deck)) return null
    const p = players.get(keyOf(e.sender, deck))
    if (!p || !p.videoId) return null
    return inFrame<YtDeckState>(p, STATE_JS)
  })

  ipcMain.handle('dj:yt:cmd', async (e, deck: unknown, cmd: unknown, value: unknown) => {
    if (!validDeck(deck) || typeof cmd !== 'string') return false
    const p = players.get(keyOf(e.sender, deck))
    if (!p || p.host.dead()) return false
    if (cmd === 'video') {
      // Scan players feed only the waveform reader: their picture stays hidden.
      p.showVideo = value === true && !isScan(deck)
      await inFrame(p, videoJs(p.showVideo))
      return true
    }
    if (cmd === 'audible') {
      // Fallback when the page could not capture the deck: let it play out directly.
      p.host.wc.setAudioMuted(value !== true)
      return true
    }
    const js = commandJs(cmd as Command, value)
    if (!js) return false
    await inFrame(p, js)
    return true
  })

  ipcMain.handle('dj:yt:unload', async (e, deck: unknown) => {
    if (!validDeck(deck)) return false
    const p = players.get(keyOf(e.sender, deck))
    if (!p || p.host.dead()) return false
    p.gen++
    p.videoId = null
    try { await p.host.wc.executeJavaScript(`document.getElementById('f').src = 'about:blank'`) } catch { /* closing */ }
    return true
  })

  /** Show a deck's player over the page's video area (CSS px), or hide it (null). */
  ipcMain.handle('dj:yt:show', (e, deck: unknown, rect: unknown) => {
    if (!validDeck(deck) || isScan(deck)) return false
    const p = players.get(keyOf(e.sender, deck))
    if (!p || p.host.dead()) return false
    const b = rect === null ? null : nativeBounds(rect, e.sender.getZoomFactor())
    p.host.show(b)
    return !!b
  })

  ipcMain.handle('dj:yt:close', (e) => { closeOwner(e.sender.id); return true })
}
