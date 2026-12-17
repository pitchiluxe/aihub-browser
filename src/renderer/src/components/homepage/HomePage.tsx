import React, { useEffect, useState, memo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus, Sparkles, LayoutGrid, Network, RefreshCw, Zap, Clock, X,
  ChevronLeft, ChevronRight, Download, Upload, Eye, EyeOff,
  FlaskConical, Bot, Newspaper, Search, Disc3, Globe2, Plane, Terminal, ArrowUpRight, Bookmark as BookmarkIcon,
} from 'lucide-react'
import { getInternalBookmarkIcon } from './InternalBookmarkIcons'
import { useShallow } from 'zustand/react/shallow'
import { useBrowserStore } from '../../store/browserStore'
import { loadBookmarks, removeBookmark, isBookmarkProtected } from '../../services/bookmarkService'
import SearchBar from './SearchBar'
import GameRoomDoor from './GameRoomDoor'
import AddBookmarkModal from './AddBookmarkModal'
import { useTheme } from '../../hooks/useTheme'
import { getHoliday, holidayThemeEnabled } from '../../services/holidayService'
import HolidayLayer from './HolidayLayer'
import FocusWidget from './FocusWidget'
import Favicon from '../common/Favicon'

// Split the graph from Home's initial chunk, then warm it during idle time so
// the user's first click does not wait for the graph module to download.
const loadBookmarkSphere = () => import('./BookmarkSphere')
const BookmarkSphere = React.lazy(loadBookmarkSphere)

interface Recommendation { url: string; title: string; reason: string; category: string; score: number; favicon: string }
interface Props { onNavigate: (url: string) => void }

const ITEMS_PER_PAGE = 16

function glassStyle(isLight: boolean): React.CSSProperties {
  return isLight
    ? { background: 'rgba(255,255,255,0.7)', border: '1px solid rgba(0,0,0,0.08)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }
    : { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }
}

export default function HomePage({ onNavigate }: Props) {
  const { isLight } = useTheme()
  // Selector: the whole-store form re-rendered the home page (and the bookmark
  // sphere under it) on every tab title, favicon and loading change.
  const { bookmarks, setBookmarks, removeBookmark: storeRemove, setAddBookmarkOpen } = useBrowserStore(useShallow(s => ({
    bookmarks: s.bookmarks, setBookmarks: s.setBookmarks,
    removeBookmark: s.removeBookmark, setAddBookmarkOpen: s.setAddBookmarkOpen,
  })))
  const [view,            setView]            = useState<'grid' | 'sphere'>('grid')
  // Day-level date only: the ticking seconds live in <ClockText>, so the
  // whole page (bookmark grid, widgets, sphere) no longer re-renders every second.
  const [time,            setTime]            = useState(() => new Date())
  const [recommendations, setRecommendations] = useState<Recommendation[]>([])
  const [loadingRecs,     setLoadingRecs]     = useState(false)
  const [greeting,        setGreeting]        = useState('')
  const [bmPage,          setBmPage]          = useState(0)
  const [bmToast,         setBmToast]         = useState<{ msg: string; ok: boolean } | null>(null)

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const schedule = () => {
      const now = new Date()
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
      t = setTimeout(() => { setTime(new Date()); schedule() }, nextMidnight.getTime() - now.getTime())
    }
    schedule()
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    const h = new Date().getHours()
    setGreeting(h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening')
  }, [])

  // Seasonal look — recomputed whenever the clock rolls over a day, so the
  // homepage dresses itself without a restart.
  const holiday = React.useMemo(
    () => (holidayThemeEnabled() ? getHoliday(time) : null),
    [time.getFullYear(), time.getMonth(), time.getDate()],
  )

  useEffect(() => {
    loadBookmarks().then(setBookmarks)
    // Recommendations read/analyze the browsing-brain profile on the main
    // process — useful but never urgent. Deferring them off the critical
    // mount path keeps first paint of the homepage snappy.
    const idle = (window as any).requestIdleCallback
      ? (cb: () => void) => (window as any).requestIdleCallback(cb, { timeout: 3000 })
      : (cb: () => void) => setTimeout(cb, 800)
    idle(() => loadRecommendations())
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadBookmarkSphere() }, 700)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(bookmarks.length / ITEMS_PER_PAGE) - 1)
    setBmPage(p => Math.min(p, maxPage))
  }, [bookmarks.length])

  const loadRecommendations = async () => {
    try {
      const recs = await window.electronAPI.brain.getRecommendations()
      if (recs?.length) setRecommendations(recs)
    } catch {}
  }

  const refreshRecommendations = async () => {
    setLoadingRecs(true)
    try {
      const recs = await window.electronAPI.brain.refreshRecommendations()
      if (recs?.length) setRecommendations(recs)
    } catch {}
    setLoadingRecs(false)
  }

  const handleRemove = async (id: string) => {
    // Main refuses protected bookmarks — don't drop it from the store either,
    // or the tile would vanish until the next reload and reappear after it.
    if (await removeBookmark(id)) storeRemove(id)
  }

  const showToast = (msg: string, ok: boolean) => {
    setBmToast({ msg, ok })
    setTimeout(() => setBmToast(null), 3200)
  }

  const handleExport = async (fmt: 'json' | 'html') => {
    const r = await window.electronAPI.bookmarks.export(fmt)
    if (r.success) showToast(`Exported ${r.count} bookmarks`, true)
    else if (r.error) showToast(`Export failed: ${r.error}`, false)
  }

  const handleImport = async () => {
    const r = await window.electronAPI.bookmarks.import()
    if (!r.success && !r.imported) return
    if (r.success) {
      showToast(`Imported ${r.imported} bookmarks${r.skipped ? ` · ${r.skipped} skipped` : ''}`, true)
      const updated = await window.electronAPI.bookmarks.getAll()
      setBookmarks(updated)
    } else if (r.error) {
      showToast(`Import failed: ${r.error}`, false)
    }
  }

  const dateStr = time.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })

  const totalPages = Math.ceil(bookmarks.length / ITEMS_PER_PAGE)
  const pageBms    = bookmarks.slice(bmPage * ITEMS_PER_PAGE, (bmPage + 1) * ITEMS_PER_PAGE)
  const isLastPage = bmPage === Math.max(0, totalPages - 1)

  const glass = glassStyle(isLight)

  if (view === 'sphere') {
    return (
      <div className="absolute inset-0 z-50">
        <React.Suspense fallback={<div className="w-full h-full" style={{ background: 'rgb(var(--ds-bg))' }} />}>
          <BookmarkSphere bookmarks={bookmarks} onNavigate={onNavigate} onRemove={handleRemove} onClose={() => setView('grid')} />
        </React.Suspense>
      </div>
    )
  }

  return (
    <div className="relative flex flex-col h-full overflow-hidden"
      style={{ background: 'linear-gradient(160deg, rgb(var(--ds-bg)) 0%, rgb(var(--ds-bg-3)) 100%)' }}>

      {/* ── Aurora background orbs — tinted by the day's holiday ── */}
      {!isLight && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
          {/* Main orb */}
          <div className="aurora-orb-1 absolute rounded-full"
            style={{ width: 700, height: 450, top: '-100px', left: '5%', background: holiday
              ? `radial-gradient(ellipse, ${holiday.colors[0]}33 0%, ${holiday.colors[0]}0d 50%, transparent 70%)`
              : 'radial-gradient(ellipse, rgb(var(--ds-accent) / 0.18) 0%, rgb(var(--ds-accent) / 0.05) 50%, transparent 70%)', filter: 'blur(50px)' }} />
          {/* Secondary orb */}
          <div className="aurora-orb-2 absolute rounded-full"
            style={{ width: 500, height: 380, top: '25%', right: '0%', background: holiday
              ? `radial-gradient(ellipse, ${holiday.colors[1]}26 0%, transparent 70%)`
              : 'radial-gradient(ellipse, rgb(var(--ds-accent-soft) / 0.10) 0%, transparent 70%)', filter: 'blur(60px)' }} />
          {/* Bottom accent */}
          <div className="aurora-orb-3 absolute rounded-full"
            style={{ width: 450, height: 320, bottom: '5%', left: '20%', background: holiday
              ? `radial-gradient(ellipse, ${holiday.colors[1]}1f 0%, ${holiday.colors[0]}0f 50%, transparent 70%)`
              : 'radial-gradient(ellipse, rgb(var(--ds-accent) / 0.08) 0%, rgba(194,175,255,0.04) 50%, transparent 70%)', filter: 'blur(70px)' }} />
          {/* Subtle dot grid */}
          <div className="absolute inset-0" style={{
            backgroundImage: holiday
              ? `radial-gradient(${holiday.colors[0]}12 1px, transparent 1px)`
              : 'radial-gradient(rgb(var(--ds-accent) / 0.06) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }} />
        </div>
      )}

      {/* Drifting holiday glyphs — behind all content, never clickable */}
      {holiday && <HolidayLayer holiday={holiday} />}

      <div className="relative flex flex-col h-full overflow-y-auto" style={{ zIndex: 1 }}>

        {/* ── Hero: Clock + Search ── */}
        <div className="flex flex-col items-center pt-10 pb-4 px-6">
          <motion.div className="text-center mb-1"
            initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <div className={`font-extralight tracking-tight tabular-nums ${isLight ? 'text-slate-800' : 'text-white'}`}
              style={{
                fontSize: 72, lineHeight: 1,
                textShadow: isLight ? 'none'
                  : holiday
                    ? `0 0 40px ${holiday.colors[0]}59, 0 0 80px ${holiday.colors[1]}26`
                    : '0 0 40px rgb(var(--ds-accent) / 0.30), 0 0 80px rgb(var(--ds-accent) / 0.12)',
              }}>
              <ClockText />
            </div>
            <div className={`text-xs mt-2 font-medium tracking-wide ${isLight ? 'text-slate-400' : 'text-slate-500'}`}>
              {holiday?.greeting || greeting} &nbsp;·&nbsp; {dateStr}
            </div>

            {/* Which holiday it is today */}
            {holiday && (
              <motion.div
                initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }}
                className="inline-flex items-center gap-1.5 mt-2.5 px-3 py-1 rounded-full"
                style={{
                  background: `${holiday.colors[0]}1f`,
                  border: `1px solid ${holiday.colors[0]}4d`,
                  boxShadow: `0 0 18px ${holiday.colors[0]}26`,
                }}
              >
                <span style={{ fontSize: 12, lineHeight: 1 }}>{holiday.emoji}</span>
                <span style={{
                  fontSize: 11, fontWeight: 700, letterSpacing: '0.04em',
                  color: isLight ? '#334155' : holiday.colors[0],
                }}>
                  {holiday.name}
                </span>
              </motion.div>
            )}
          </motion.div>

          {/* Search */}
          <motion.div className="w-full max-w-2xl mt-5"
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 }}>
            <SearchBar onNavigate={onNavigate} />
          </motion.div>

          <GameRoomDoor isLight={isLight} onEnter={() => useBrowserStore.getState().focusOrOpenPage('aihub://games', 'games')} />
          <button type="button"
            className="group relative mt-4 grid w-full max-w-[340px] grid-cols-[32px_minmax(0,1fr)_32px] items-center gap-2 rounded-xl border border-[#477653] bg-gradient-to-r from-[#102520] via-[#192e24] to-[#102520] px-3 py-3 text-center text-[#edfff2] shadow-[0_6px_22px_#174d3438] transition-colors hover:border-[#a8fa75] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#68ba53]"
            onClick={() => useBrowserStore.getState().focusOrOpenPage('aihub://tech-hub', 'tech-hub')}>
            <span className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#a8fa75] to-transparent" aria-hidden="true" />
            <span className="grid h-8 w-8 place-items-center rounded-md bg-[#a8fa75]/15 text-[#a8fa75]"><Terminal size={18} aria-hidden="true" /></span>
            <span><strong className="block font-mono text-base font-bold">Tech Hub</strong><span className="block text-xs text-[#b9d6c5]">Career roadmaps, labs, and jobs</span></span>
            <ArrowUpRight size={16} className="justify-self-center text-[#a8fa75]" aria-hidden="true" />
          </button>

        </div>

        {/* ── Feature shortcuts ── */}
        <motion.div className="flex justify-center gap-2.5 px-6 pb-5 flex-wrap"
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }}>
          <FeaturePill icon={<Network size={13} />} label="Obsidian" color="#8b5cf6"
            onClick={() => onNavigate('aihub://obsidian-graph')} />
          <FeaturePill icon={<FlaskConical size={13} />} label="Research Mode" color="#38bdf8"
            onClick={() => (window as any).electronAPI?._openPage?.('research') ?? onNavigate('aihub://research')} />
          <FeaturePill icon={<Bot size={13} />} label="Agent Mode" color="#a78bfa"
            onClick={() => onNavigate('aihub://agents')} />
          <FeaturePill icon={<Newspaper size={13} />} label="AI News" color="#fb923c"
            onClick={() => onNavigate('https://news.ycombinator.com')} />
          <FeaturePill icon={<Network size={13} />} label="Bookmark Sphere" color="#34d399"
            onClick={() => setView('sphere')}
            onPointerEnter={() => { void loadBookmarkSphere() }}
            onFocus={() => { void loadBookmarkSphere() }} />
          <FeaturePill icon={<Search size={13} />} label="History Search" color="#c084fc"
            onClick={() => onNavigate('aihub://history')} />
          <FeaturePill icon={<Disc3 size={13} />} label="AIHub DJ" color="#f43f5e"
            onClick={() => onNavigate('aihub://dj')} />
        </motion.div>

        {/* ── Focus session — sits under the shortcut pills ── */}
        <motion.div className="flex flex-wrap justify-center items-start gap-2.5 px-6 pb-5"
          initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
          <FlightsRentalsButton isLight={isLight} onClick={() => onNavigate('aihub://flights-rentals')} />
          <FocusWidget isLight={isLight} />
          <TravelButton isLight={isLight} onClick={() => onNavigate('aihub://travel')} />
          <NewsButton isLight={isLight} onClick={() => onNavigate('aihub://news')} />
        </motion.div>

        {/* ── Bookmarks ── */}
        <motion.div className="px-6 pb-5"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.22 }}>
          <div className="max-w-3xl mx-auto">

            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-500" style={{ boxShadow: '0 0 6px #3b82f6' }} />
                <span className={`text-[11px] font-bold uppercase tracking-widest ${isLight ? 'text-slate-400' : 'text-slate-600'}`}>Bookmarks</span>
                {totalPages > 1 && (
                  <span className={`text-[10px] ml-1 ${isLight ? 'text-slate-300' : 'text-slate-700'}`}>{bmPage + 1}/{totalPages}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {totalPages > 1 && (
                  <div className="flex items-center gap-0.5 no-drag" style={glass}>
                    <button onClick={() => setBmPage(p => Math.max(0, p - 1))} disabled={bmPage === 0}
                      className={`w-6 h-6 flex items-center justify-center rounded-lg disabled:opacity-25 transition-all ${isLight ? 'text-slate-500 hover:text-slate-800' : 'text-slate-500 hover:text-slate-200'}`}>
                      <ChevronLeft size={12} />
                    </button>
                    <button onClick={() => setBmPage(p => Math.min(totalPages - 1, p + 1))} disabled={isLastPage}
                      className={`w-6 h-6 flex items-center justify-center rounded-lg disabled:opacity-25 transition-all ${isLight ? 'text-slate-500 hover:text-slate-800' : 'text-slate-500 hover:text-slate-200'}`}>
                      <ChevronRight size={12} />
                    </button>
                  </div>
                )}

                <div className="flex items-center no-drag" style={{ ...glass, borderRadius: 8 }}>
                  <ExportImportMenu isLight={isLight} onExport={handleExport} onImport={handleImport} />
                </div>

                <div className="flex items-center gap-0.5 p-0.5 rounded-xl no-drag" style={glass}>
                  <ViewBtn isLight={isLight} active={view === 'grid'} onClick={() => setView('grid')} label="Grid">
                    <LayoutGrid size={12} />
                  </ViewBtn>
                  <ViewBtn isLight={isLight} active={false} /* sphere view early-returns above, so this button is never the active one */ onClick={() => setView('sphere')} label="Sphere">
                    <Network size={12} />
                  </ViewBtn>
                </div>
              </div>
            </div>

            {/* Bookmark grid — larger tiles */}
            <div className="flex flex-wrap justify-center gap-5" style={{ minHeight: 104 }}>
              {pageBms.map((bm, i) => (
                <BookmarkTile key={bm.id} bm={bm} index={i} isLight={isLight} onNavigate={onNavigate} onRemove={handleRemove} />
              ))}

              {isLastPage && (
                <button onClick={() => setAddBookmarkOpen(true)} className="flex flex-col items-center gap-2 group no-drag" style={{ width: 88 }}>
                  <div
                    className="w-16 h-16 rounded-[18px] flex items-center justify-center transition-all duration-200 group-hover:scale-105"
                    style={{
                      background: isLight ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.03)',
                      border: isLight ? '1.5px dashed rgba(0,0,0,0.12)' : '1.5px dashed rgba(255,255,255,0.10)',
                    }}
                    onMouseEnter={e => {
                      (e.currentTarget as HTMLElement).style.borderColor = 'rgba(59,130,246,0.45)'
                      ;(e.currentTarget as HTMLElement).style.background = 'rgba(59,130,246,0.07)'
                    }}
                    onMouseLeave={e => {
                      (e.currentTarget as HTMLElement).style.borderColor = isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.10)'
                      ;(e.currentTarget as HTMLElement).style.background = isLight ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.03)'
                    }}
                  >
                    <Plus size={22} className={`transition-colors group-hover:text-blue-400 ${isLight ? 'text-slate-300' : 'text-slate-700'}`} />
                  </div>
                  <span className={`text-[11px] text-center ${isLight ? 'text-slate-300' : 'text-slate-700'}`}>Add</span>
                </button>
              )}
            </div>

            {/* Dot pagination */}
            {totalPages > 1 && (
              <div className="flex justify-center gap-1.5 mt-4">
                {Array.from({ length: totalPages }).map((_, i) => (
                  <button key={i} onClick={() => setBmPage(i)}
                    className={`rounded-full transition-all duration-200 no-drag ${
                      i === bmPage ? 'w-4 h-1.5 bg-blue-500' : `w-1.5 h-1.5 ${isLight ? 'bg-slate-200 hover:bg-slate-300' : 'bg-slate-800 hover:bg-slate-600'}`
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </motion.div>

        {/* ── Divider ── */}
        <div className="max-w-3xl mx-auto w-full px-6 mb-5">
          <div style={{ height: 1, background: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)' }} />
        </div>

        {/* ── AI Recommendations ── */}
        <motion.div className="px-6 pb-5 max-w-3xl mx-auto w-full"
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Zap size={12} className="text-blue-400" />
              <span className={`text-[11px] font-bold uppercase tracking-widest ${isLight ? 'text-slate-400' : 'text-slate-600'}`}>AI Picks For You</span>
            </div>
            <button onClick={refreshRecommendations} disabled={loadingRecs}
              className={`flex items-center gap-1 text-xs transition-colors disabled:opacity-40 no-drag ${isLight ? 'text-slate-400 hover:text-blue-600' : 'text-slate-600 hover:text-blue-400'}`}>
              <RefreshCw size={11} className={loadingRecs ? 'animate-spin' : ''} />
              Refresh
            </button>
          </div>

          {recommendations.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 h-24 rounded-2xl text-xs"
              style={{
                border: isLight ? '1px dashed rgba(0,0,0,0.08)' : '1px dashed rgba(255,255,255,0.06)',
                background: isLight ? 'rgba(0,0,0,0.02)' : 'rgba(255,255,255,0.02)',
                color: isLight ? '#94a3b8' : '#334155',
              }}>
              <Sparkles size={16} className="text-blue-500/30" />
              Browse a few sites — AI will personalise your recommendations
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {recommendations.slice(0, 6).map((rec, i) => (
                <RecCard key={rec.url} rec={rec} index={i} isLight={isLight} onNavigate={onNavigate} />
              ))}
            </div>
          )}
        </motion.div>

        {/* ── Recent Activity ── */}
        <RecentActivity isLight={isLight} onNavigate={onNavigate} />
        <div className="h-8" />
      </div>

      <AddBookmarkModal />

      {/* ── Toast ── */}
      <AnimatePresence>
        {bmToast && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-2xl text-xs font-medium no-drag pointer-events-none"
            style={{
              background: bmToast.ok ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)',
              border: `1px solid ${bmToast.ok ? 'rgba(16,185,129,0.28)' : 'rgba(239,68,68,0.28)'}`,
              backdropFilter: 'blur(20px)',
              color: bmToast.ok ? (isLight ? '#065f46' : '#6ee7b7') : (isLight ? '#991b1b' : '#fca5a5'),
              boxShadow: '0 4px 24px rgba(0,0,0,0.4)',
            }}
          >
            <span>{bmToast.ok ? '✓' : '✕'}</span>
            {bmToast.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Feature pill ─────────────────────────────────────────────────────────────
function FlightsRentalsButton({ isLight, onClick }: { isLight: boolean; onClick: () => void }) {
  return <button onClick={onClick} className="no-drag" title="Compare flights, car rentals and vacation stays"
    style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 14px', borderRadius: 999, cursor: 'pointer', background: isLight ? 'rgba(255,255,255,0.82)' : 'rgba(20,26,44,0.9)', border: isLight ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.09)', color: isLight ? '#3a4062' : '#bcc2e0', fontSize: 12.5, fontWeight: 600 }}>
    <Plane size={13} style={{ color: '#86c9a7' }} /> Flights &amp; Rentals
  </button>
}

/** Opens Travel the World — styled as a sibling of the Focus button. */
function TravelButton({ isLight, onClick }: { isLight: boolean; onClick: () => void }) {
  const panel: React.CSSProperties = isLight
    ? { background: 'rgba(255,255,255,0.82)', border: '1px solid rgba(0,0,0,0.08)' }
    : { background: 'rgba(20,26,44,0.9)', border: '1px solid rgba(255,255,255,0.09)' }
  return (
    <button onClick={onClick} className="no-drag" title="Travel the World — explore any country"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 14px', borderRadius: 999, cursor: 'pointer',
        ...panel, color: isLight ? '#3a4062' : '#bcc2e0', fontSize: 12.5, fontWeight: 600,
      }}>
      <Globe2 size={13} style={{ color: '#22d3ee' }} /> Travel the World
    </button>
  )
}

/** Opens the World News newsroom — a live red dot, because it is live. */
function NewsButton({ isLight, onClick }: { isLight: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="no-drag" title="World News — every desk, every country, the kitchen"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 14px', borderRadius: 999, cursor: 'pointer',
        background: isLight ? 'rgba(255,255,255,0.82)' : 'rgba(20,26,44,0.9)',
        border: isLight ? '1px solid rgba(220,38,38,0.25)' : '1px solid rgba(248,113,113,0.28)',
        color: isLight ? '#3a4062' : '#bcc2e0', fontSize: 12.5, fontWeight: 600,
      }}>
      <span style={{ position: 'relative', width: 7, height: 7 }}>
        <span style={{ position: 'absolute', inset: 0, borderRadius: 99, background: '#ef4444' }} />
        <span style={{ position: 'absolute', inset: 0, borderRadius: 99, background: '#ef4444', animation: 'aihubNewsPing 1.6s cubic-bezier(0,0,.2,1) infinite' }} />
      </span>
      <Newspaper size={13} style={{ color: '#f87171' }} /> News
      <style>{'@keyframes aihubNewsPing{75%,100%{transform:scale(2.4);opacity:0}}'}</style>
    </button>
  )
}

function FeaturePill({ icon, label, color, onClick, onPointerEnter, onFocus }: {
  icon: React.ReactNode
  label: string
  color: string
  onClick: () => void
  onPointerEnter?: () => void
  onFocus?: () => void
}) {
  return (
    <button onClick={onClick} className="feature-pill no-drag" style={{ '--pill-color': color } as any}
      onPointerEnter={onPointerEnter}
      onFocus={onFocus}
      onMouseEnter={e => {
        const el = e.currentTarget as HTMLElement
        el.style.background = `${color}18`
        el.style.borderColor = `${color}45`
        el.style.color = color
      }}
      onMouseLeave={e => {
        const el = e.currentTarget as HTMLElement
        el.style.background = ''
        el.style.borderColor = ''
        el.style.color = ''
      }}>
      {icon}
      {label}
    </button>
  )
}

// ── Export / Import dropdown ──────────────────────────────────────────────────
function ExportImportMenu({ isLight, onExport, onImport }: {
  isLight: boolean
  onExport: (fmt: 'json' | 'html') => void
  onImport: () => void
}) {
  const [open, setOpen] = useState(false)
  const [dropPos, setDropPos] = useState({ top: 0, right: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      setDropPos({ top: r.bottom + 6, right: window.innerWidth - r.right })
    }
    setOpen(o => !o)
  }

  const iconColor = isLight
    ? (open ? '#374151' : '#6b7280')
    : (open ? '#e2e8f0' : '#94a3b8')

  const menuBg     = isLight ? '#ffffff'  : '#0c1628'
  const menuBorder = isLight ? '1.5px solid rgba(37,99,235,0.25)' : '1.5px solid rgba(59,130,246,0.35)'
  const menuShadow = isLight
    ? '0 8px 32px rgba(0,0,0,0.16), 0 2px 8px rgba(0,0,0,0.08)'
    : '0 20px 60px rgba(0,0,0,0.9), 0 4px 16px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.06)'
  const dividerBg  = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.10)'

  return (
    <div>
      <button ref={btnRef} onClick={toggle} title="Export / Import bookmarks"
        className="w-7 h-7 flex items-center justify-center rounded-lg transition-all"
        style={{ color: iconColor }}
        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = isLight ? '#111827' : '#e2e8f0' }}
        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = iconColor }}
      >
        <Download size={12} />
      </button>

      {createPortal(
        <>
          {open && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 99997 }} onClick={() => setOpen(false)} />
          )}
          <AnimatePresence>
            {open && (
              <motion.div
                key="export-import-dropdown"
                initial={{ opacity: 0, scale: 0.95, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: -4 }}
                transition={{ duration: 0.12 }}
                style={{
                  position: 'fixed', top: dropPos.top, right: dropPos.right,
                  zIndex: 99998, width: 210, background: menuBg,
                  border: menuBorder, borderRadius: 14, overflow: 'hidden', boxShadow: menuShadow,
                }}
              >
                <div style={{
                  padding: '8px 14px 7px',
                  borderBottom: isLight ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.08)',
                }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: isLight ? '#94a3b8' : '#3d5080', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Bookmarks</span>
                </div>
                <MenuItem isLight={isLight} icon={<Download size={12} />} label="Export as JSON" onClick={() => { onExport('json'); setOpen(false) }} />
                <MenuItem isLight={isLight} icon={<Download size={12} />} label="Export as HTML" onClick={() => { onExport('html'); setOpen(false) }} sub="Chrome / Firefox compatible" />
                <div style={{ height: 1, background: dividerBg, margin: '2px 12px' }} />
                <MenuItem isLight={isLight} icon={<Upload size={12} />} label="Import bookmarks" onClick={() => { onImport(); setOpen(false) }} sub="JSON or HTML (Chrome, Firefox…)" />
              </motion.div>
            )}
          </AnimatePresence>
        </>,
        document.body
      )}
    </div>
  )
}

function MenuItem({ isLight, icon, label, sub, onClick }: { isLight: boolean; icon: React.ReactNode; label: string; sub?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-start gap-2.5 w-full px-3 py-2.5 text-left transition-all"
      style={{ color: isLight ? '#6b7280' : '#94a3b8' }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLElement).style.background = isLight ? 'rgba(37,99,235,0.05)' : 'rgba(59,130,246,0.09)'
        ;(e.currentTarget as HTMLElement).style.color = isLight ? '#111827' : '#e2e8f0'
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.background = 'transparent'
        ;(e.currentTarget as HTMLElement).style.color = isLight ? '#6b7280' : '#94a3b8'
      }}
    >
      <span className="mt-0.5 shrink-0 text-blue-500">{icon}</span>
      <div>
        <div className="text-xs font-medium leading-tight">{label}</div>
        {sub && <div className={`text-[10px] mt-0.5 leading-tight ${isLight ? 'text-slate-400' : 'text-slate-600'}`}>{sub}</div>}
      </div>
    </button>
  )
}

// ── Bookmark tile ─────────────────────────────────────────────────────────────
function BookmarkTile({ bm, index, isLight, onNavigate, onRemove }: {
  bm: any; index: number; isLight: boolean; onNavigate: (u: string) => void; onRemove: (id: string) => void
}) {
  const [hovered, setHovered] = useState(false)
  const internal = getInternalBookmarkIcon(bm.url)
  // Internal pages own their tile colour — the saved bm.color is already baked
  // into the user's data.json and can't be corrected there after the fact.
  const tint = internal?.accent ?? bm.color

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.82 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: index * 0.018, duration: 0.22, ease: [0.34, 1.56, 0.64, 1] }}
      className="flex flex-col items-center gap-2 group no-drag relative shrink-0"
      style={{ width: 88 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Remove badge — omitted entirely for protected bookmarks */}
      <AnimatePresence>
        {hovered && !isBookmarkProtected(bm.url) && (
          <motion.button
            initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.5 }}
            transition={{ duration: 0.1 }}
            onClick={e => { e.stopPropagation(); onRemove(bm.id) }}
            className="absolute -top-1.5 -right-1.5 z-10 w-5 h-5 rounded-full flex items-center justify-center"
            style={{ background: 'rgba(239,68,68,0.92)', border: '1.5px solid rgba(255,255,255,0.2)', boxShadow: '0 2px 8px rgba(239,68,68,0.4)' }}
            title="Remove bookmark"
          >
            <X size={9} className="text-white" />
          </motion.button>
        )}
      </AnimatePresence>

      <button
        onClick={() => onNavigate(bm.url)}
        className="w-16 h-16 flex items-center justify-center relative overflow-hidden bm-tile-icon"
        style={{
          borderRadius: 18,
          background: `linear-gradient(145deg, ${tint}22, ${tint}10)`,
          border: `1.5px solid ${tint}30`,
          boxShadow: `0 4px 20px ${tint}18, inset 0 1px 0 rgba(255,255,255,0.08)`,
        }}
      >
        {internal ? (
          <internal.Icon size={30} />
        ) : (
          <Favicon url={bm.url} savedIcon={bm.favicon} size={32} className="w-8 h-8 object-contain"
            fallback={<BookmarkIcon size={28} style={{ color: tint }} aria-hidden="true" />} />
        )}
        <div className="absolute inset-0 rounded-[17px] bg-white/0 group-hover:bg-white/[0.05] transition-all duration-200" />
      </button>

      <button onClick={() => onNavigate(bm.url)} className="w-full max-w-full min-w-0 text-center" title={bm.title}>
        {/* truncate (nowrap + ellipsis) guarantees the label can never widen or
            heighten the fixed-width tile, so the grid stays aligned no matter
            how long the title is. */}
        <span className={`text-[11px] text-center leading-tight truncate block w-full max-w-full transition-colors ${
          isLight ? 'text-slate-400 group-hover:text-slate-700' : 'text-slate-600 group-hover:text-slate-300'
        }`}>
          {bm.title}
        </span>
      </button>
    </motion.div>
  )
}

// ── View toggle button ────────────────────────────────────────────────────────
function ViewBtn({ isLight, active, onClick, label, children }: {
  isLight: boolean; active: boolean; onClick: () => void; label: string; children: React.ReactNode
}) {
  return (
    <button onClick={onClick} title={label}
      className={`w-7 h-7 flex items-center justify-center rounded-lg transition-all duration-150 no-drag ${
        active
          ? 'bg-blue-600 text-white shadow-[0_2px_10px_rgba(59,130,246,0.4)]'
          : isLight
            ? 'text-slate-400 hover:text-slate-700 hover:bg-black/[0.05]'
            : 'text-slate-600 hover:text-slate-300 hover:bg-white/[0.06]'
      }`}>
      {children}
    </button>
  )
}

// ── Recommendation card ───────────────────────────────────────────────────────
function RecCard({ rec, index, isLight, onNavigate }: { rec: Recommendation; index: number; isLight: boolean; onNavigate: (u: string) => void }) {
  const glass = glassStyle(isLight)
  return (
    <motion.button
      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.28 + index * 0.05, ease: [0.4, 0, 0.2, 1] }}
      onClick={() => onNavigate(rec.url)}
      className="flex items-start gap-2.5 p-3 rounded-xl text-left group no-drag transition-all duration-150"
      style={{ ...glass, boxShadow: isLight ? '0 2px 10px rgba(0,0,0,0.05)' : '0 2px 14px rgba(0,0,0,0.3)' }}
      onMouseEnter={e => {
        const el = e.currentTarget as HTMLElement
        el.style.background = isLight ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.07)'
        el.style.borderColor = isLight ? 'rgba(37,99,235,0.2)' : 'rgba(59,130,246,0.22)'
        el.style.transform = 'translateY(-1px)'
        el.style.boxShadow = isLight ? '0 4px 16px rgba(0,0,0,0.1)' : '0 4px 20px rgba(0,0,0,0.4)'
      }}
      onMouseLeave={e => {
        const el = e.currentTarget as HTMLElement
        el.style.background = ''
        el.style.borderColor = ''
        el.style.transform = ''
        el.style.boxShadow = isLight ? '0 2px 10px rgba(0,0,0,0.05)' : '0 2px 14px rgba(0,0,0,0.3)'
      }}
    >
      <Favicon url={rec.url} size={28} className="w-7 h-7 rounded-xl shrink-0 mt-0.5" />
      <div className="min-w-0">
        <div className={`text-xs font-semibold truncate transition-colors group-hover:text-blue-500 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>{rec.title}</div>
        <div className={`text-[10px] truncate mt-0.5 ${isLight ? 'text-slate-400' : 'text-slate-600'}`}>{rec.reason}</div>
      </div>
    </motion.button>
  )
}

// ── Recent Activity ───────────────────────────────────────────────────────────
const RecentActivity = memo(function RecentActivity({ isLight, onNavigate }: { isLight: boolean; onNavigate: (url: string) => void }) {
  const [recent,  setRecent]  = useState<any[]>([])
  const [visible, setVisible] = useState(() => localStorage.getItem('hideRecent') !== '1')
  const glass = glassStyle(isLight)

  useEffect(() => {
    window.electronAPI.history.getAll().then((h: any[]) => setRecent(h.slice(0, 10)))
  }, [])

  const toggleVisible = () => {
    setVisible(v => {
      const next = !v
      localStorage.setItem('hideRecent', next ? '0' : '1')
      return next
    })
  }

  if (recent.length === 0) return null

  return (
    <div className="px-6 pb-4 max-w-3xl mx-auto w-full">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Clock size={12} className={isLight ? 'text-slate-300' : 'text-slate-700'} />
          <span className={`text-[11px] font-bold uppercase tracking-widest ${isLight ? 'text-slate-400' : 'text-slate-600'}`}>Recent</span>
        </div>
        <button onClick={toggleVisible} title={visible ? 'Hide recent' : 'Show recent'}
          className={`flex items-center gap-1 text-[10px] transition-colors no-drag ${isLight ? 'text-slate-300 hover:text-slate-500' : 'text-slate-700 hover:text-slate-400'}`}>
          {visible ? <EyeOff size={11} /> : <Eye size={11} />}
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      <AnimatePresence>
        {visible && (
          <motion.div
            initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="flex gap-2 overflow-x-auto pb-1 no-scrollbar"
          >
            {recent.map((h, i) => (
              <motion.button key={h.id}
                initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.03 }}
                onClick={() => onNavigate(h.url)}
                className="flex items-center gap-2 shrink-0 px-3 py-1.5 rounded-xl transition-all duration-150 max-w-[160px] no-drag"
                style={glass}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLElement).style.background = isLight ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.08)'
                  ;(e.currentTarget as HTMLElement).style.borderColor = isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.14)'
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLElement).style.background = ''
                  ;(e.currentTarget as HTMLElement).style.borderColor = ''
                }}
              >
                <Favicon url={h.url} size={14} className="w-3.5 h-3.5 rounded shrink-0" />
                <span className={`text-xs truncate ${isLight ? 'text-slate-500' : 'text-slate-500'}`}>
                  {h.title || (() => { try { return new URL(h.url).hostname.replace('www.', '') } catch { return h.url } })()}
                </span>
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
})

/** The seconds-ticking clock, isolated so only this text re-renders each second. */
function ClockText() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return <>{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</>
}
