import { describe, expect, it } from 'vitest'
import { FAILED_RETRY_MS, MAX_REVIVES, PlayerWatch, STUCK_MS } from './playerWatch'

const run = (w: PlayerWatch, from: number, to: number, t: (ms: number) => number, wanted = true, ad = false) => {
  const actions: string[] = []
  for (let ms = from; ms <= to; ms += 150) {
    const a = w.report(ms, { t: t(ms), ad }, wanted)
    if (a !== 'none') actions.push(`${a}@${ms}`)
  }
  return actions
}

describe('PlayerWatch', () => {
  it('stays quiet while the song plays', () => {
    const w = new PlayerWatch(); w.reset(0)
    expect(run(w, 0, 60_000, ms => ms / 1000)).toEqual([])
    expect(w.goodT).toBeGreaterThan(59)
  })

  it('revives a player stuck at one position, then gives up', () => {
    const w = new PlayerWatch(); w.reset(0)
    run(w, 0, 10_000, ms => ms / 1000) // plays to 10 s
    const actions = run(w, 10_150, 10_000 + STUCK_MS * (MAX_REVIVES + 2), () => 0) // reset to 0:00 and stuck
    expect(actions.length).toBe(MAX_REVIVES + 1)
    expect(actions.slice(0, MAX_REVIVES).every(a => a.startsWith('revive'))).toBe(true)
    expect(actions[MAX_REVIVES].startsWith('give-up')).toBe(true)
    expect(w.goodT).toBeCloseTo(10, 0)
  })

  it('never counts an ad or a song the DJ paused as stuck', () => {
    const w = new PlayerWatch(); w.reset(0)
    expect(run(w, 0, STUCK_MS * 3, () => 5, true, true)).toEqual([])
    expect(run(w, 0, STUCK_MS * 3, () => 5, false)).toEqual([])
  })

  it('a new song starts with fresh revivals', () => {
    const w = new PlayerWatch(); w.reset(0)
    run(w, 0, STUCK_MS * 5, () => 3)
    w.reset(0)
    expect(run(w, 0, STUCK_MS + 300, () => 3)[0]).toMatch(/^revive/)
  })

  it('a reported failure revives at once, a few seconds apart, then gives up', () => {
    const w = new PlayerWatch(); w.reset(0)
    const acts: string[] = []
    for (let ms = 0; ms <= 20_000; ms += 150) { const a = w.report(ms, { t: 0, ad: false }, true, true); if (a !== 'none') acts.push(`${a}@${ms}`) }
    expect(acts[0]).toBe('revive@0')
    expect(acts.slice(0, MAX_REVIVES).every(a => a.startsWith('revive'))).toBe(true)
    expect(acts[MAX_REVIVES]).toMatch(/^give-up/)
    // Never faster than one action per FAILED_RETRY_MS.
    const at = acts.map(a => Number(a.split('@')[1]))
    expect(at.slice(1).every((t, i) => t - at[i] >= FAILED_RETRY_MS)).toBe(true)
  })
})
