/**
 * Notices a YouTube player that has stopped making progress while the DJ
 * wants it playing.
 *
 * Seen live: after a jump the hidden player buffered, then reset itself to
 * "unstarted" at 0:00. The deck still believed it was playing, so Automix
 * waited on it for ever. The console looked frozen and the set never moved on.
 *
 * `report()` is fed every state poll. It answers 'revive' once the player has
 * stood still for STUCK_MS (reload the song where it was), and 'give-up' when
 * reviving has not helped (treat the song as finished so the set moves on).
 * Ads, and the DJ not wanting the song to play, never count as stuck.
 */

/** How long a wanted song may stand still (buffering, unstarted, paused) before it is revived. */
export const STUCK_MS = 12_000
/** Revivals per song before giving up on it. */
export const MAX_REVIVES = 2

/** A player that reports a failure is reloaded straight away, but not more often than this. */
export const FAILED_RETRY_MS = 4000

export type WatchAction = 'none' | 'revive' | 'give-up'

export class PlayerWatch {
  private lastT = -1
  private movedAt = 0
  private revives = 0
  private failedAt = -Infinity
  /** The last position the player was really seen playing at. */
  goodT = 0

  /** A new song (or a deliberate jump): forget the old progress. */
  reset(now: number, at = 0, newSong = true): void {
    this.lastT = -1
    this.movedAt = now
    this.goodT = at
    if (newSong) { this.revives = 0; this.failedAt = -Infinity }
  }

  /**
   * `failed`: the player itself reported a playback failure — revive at once
   * rather than waiting out STUCK_MS (but at most once per FAILED_RETRY_MS).
   */
  report(now: number, s: { t: number; ad: boolean }, wanted: boolean, failed = false): WatchAction {
    if (!wanted || (s.ad && !failed)) { this.movedAt = now; this.lastT = -1; return 'none' }
    if (failed && now - this.failedAt >= FAILED_RETRY_MS) {
      this.failedAt = now
      this.movedAt = now
      if (this.revives >= MAX_REVIVES) return 'give-up'
      this.revives++
      return 'revive'
    }
    if (this.lastT < 0 || Math.abs(s.t - this.lastT) > 0.05) {
      if (this.lastT >= 0 && s.t > this.lastT) this.goodT = s.t
      this.lastT = s.t
      this.movedAt = now
      return 'none'
    }
    if (now - this.movedAt < STUCK_MS) return 'none'
    this.movedAt = now
    if (this.revives >= MAX_REVIVES) return 'give-up'
    this.revives++
    return 'revive'
  }
}
