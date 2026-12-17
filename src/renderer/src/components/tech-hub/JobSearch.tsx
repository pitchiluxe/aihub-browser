import { useMemo, useState } from 'react'
import { ArrowUpRight, BellRing, Briefcase, Coffee, Download, ExternalLink, ListChecks, Plus, Trash2 } from 'lucide-react'
import {
  APP_STATUSES, applicationsCsv, FOLLOW_UP_DAYS, hiringCafeUrl, isJobApplications, jobBoards, needsFollowUp,
  type AppStatus, type JobApplication,
} from './jobBoards'
import { usePersistentState } from './useTechHubState'

type JobTab = 'hiringcafe' | 'boards' | 'tracker'
const isJobTab = (value: unknown): value is JobTab => value === 'hiringcafe' || value === 'boards' || value === 'tracker'

const TABS: { id: JobTab; label: string; icon: typeof Coffee }[] = [
  { id: 'hiringcafe', label: 'Hiring Cafe', icon: Coffee },
  { id: 'boards', label: 'All boards', icon: Briefcase },
  { id: 'tracker', label: 'Applications', icon: ListChecks },
]

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
const webUrl = (url: string) => { try { return ['https:', 'http:'].includes(new URL(url).protocol) } catch { return false } }

export default function JobSearch({ role, onOpen }: { role: string; onOpen: (url: string) => void }) {
  const [tab, setTab] = usePersistentState<JobTab>('jobTab', 'hiringcafe', isJobTab)
  const [location, setLocation] = useState('')
  const [cafeQuery, setCafeQuery] = useState('')
  const [apps, setApps] = usePersistentState<JobApplication[]>('applications', [], isJobApplications)
  const boards = jobBoards(role, location)
  const followUps = apps.filter(app => needsFollowUp(app)).length
  const query = (cafeQuery || role).trim()

  return <div className="th-jobs">
    <div className="th-jobs-tabs" role="tablist" aria-label="Job search">
      {TABS.map(({ id, label, icon: Icon }) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
        <Icon size={14} aria-hidden="true" /> {label}
        {id === 'tracker' && apps.length > 0 && <span className="th-jobs-count">{apps.length}</span>}
        {id === 'tracker' && followUps > 0 && <span className="th-jobs-alert" title={`${followUps} to follow up`}><BellRing size={11} /></span>}
      </button>)}
    </div>

    {tab === 'hiringcafe' && <section className="th-cafe" role="tabpanel" aria-label="Hiring Cafe">
      <div className="th-cafe-hero">
        <span className="th-cafe-mark"><Coffee size={22} aria-hidden="true" /></span>
        <div>
          <h3>Hiring Cafe</h3>
          <p>A job search engine that reads openings directly from company career pages, so listings are current and there are no reposted or ghost jobs. Free, no account needed to search.</p>
        </div>
      </div>
      <div className="th-filter-bar">
        <label className="th-search"><span>search</span><input value={cafeQuery} maxLength={100} placeholder={role || 'Role, skill or company'}
          aria-label="Hiring Cafe search" onChange={event => setCafeQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && query) onOpen(hiringCafeUrl(query)) }} /></label>
        <button className="th-btn th-btn-primary" disabled={!query} onClick={() => onOpen(hiringCafeUrl(query))}><ArrowUpRight size={15} /> Search Hiring Cafe</button>
        <button className="th-btn" onClick={() => onOpen('https://hiringcafe.com/')}><ExternalLink size={14} /> Open home</button>
      </div>
      <ul className="th-cafe-tips">
        <li>Use the <strong>Date posted</strong> filter and pick “past 24 hours” to be among the first applicants.</li>
        <li>Set <strong>Workplace</strong> to Remote or Hybrid and add your city on the site to narrow the results.</li>
        <li>Found one worth applying to? Add it to <button className="th-link" onClick={() => setTab('tracker')}>Applications</button> so you can follow up.</li>
      </ul>
    </section>}

    {tab === 'boards' && <section role="tabpanel" aria-label="All job boards" className="th-jobs-boards">
      <p className="th-lede">Live listings for <strong>{role || 'your chosen role'}</strong>. When the same requirement shows up again and again, add it to your skill tracker.</p>
      <label className="th-search th-search-wide"><span>location</span><input value={location} onChange={event => setLocation(event.target.value)} maxLength={100} placeholder="City, region, or Remote" aria-label="Location" /></label>
      <div className="th-resource-grid">{boards.map(board => <button key={board.name} className={`th-card${board.featured ? ' th-card-featured' : ''}`} disabled={!role} onClick={() => onOpen(board.url)}>
        <span className="th-card-head"><code>{new URL(board.url).hostname.replace(/^www\./, '')}</code><ArrowUpRight size={14} aria-hidden="true" /></span>
        <strong>{board.name}</strong><small>{board.note}</small>
      </button>)}</div>
      <p className="th-note">Tip: search “{role || 'your role'}” plus a tool you know (e.g. “Splunk”, “Terraform”) to find roles that match your evidence.</p>
    </section>}

    {tab === 'tracker' && <ApplicationTracker apps={apps} setApps={setApps} role={role} onOpen={onOpen} />}
  </div>
}

function ApplicationTracker({ apps, setApps, role, onOpen }: {
  apps: JobApplication[]
  setApps: (update: (current: JobApplication[]) => JobApplication[]) => void
  role: string
  onOpen: (url: string) => void
}) {
  const [company, setCompany] = useState('')
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [filter, setFilter] = useState<AppStatus | 'All'>('All')
  const [message, setMessage] = useState('')
  const now = Date.now()

  const counts = useMemo(() => Object.fromEntries(APP_STATUSES.map(s => [s, apps.filter(a => a.status === s).length])) as Record<AppStatus, number>, [apps])
  const shown = apps
    .filter(app => filter === 'All' || app.status === filter)
    .sort((a, b) => Number(needsFollowUp(b, now)) - Number(needsFollowUp(a, now)) || b.updatedAt - a.updatedAt)
  const linkOk = !link.trim() || webUrl(link.trim())

  function add() {
    if (!company.trim() || !linkOk) return
    const at = Date.now()
    setApps(current => [{
      id: newId(), status: 'Saved' as AppStatus, company: company.trim().slice(0, 120), role: (title.trim() || role).slice(0, 120), url: link.trim().slice(0, 2000),
      createdAt: at, updatedAt: at, notes: '',
    }, ...current].slice(0, 500))
    setCompany(''); setTitle(''); setLink(''); setMessage('')
  }
  const patch = (id: string, change: Partial<JobApplication>) =>
    setApps(current => current.map(app => app.id === id ? { ...app, ...change, ...(change.status && change.status !== app.status ? { updatedAt: Date.now() } : {}) } : app))

  async function exportCsv() {
    try {
      const saved = await window.electronAPI.file.saveText({ filename: 'job-applications.csv', content: applicationsCsv(apps) })
      setMessage(saved?.success ? 'Exported.' : saved?.canceled ? '' : 'Could not export the file.')
    } catch { setMessage('Could not export the file.') }
  }

  return <section className="th-tracker" role="tabpanel" aria-label="Application tracker">
    <div className="th-tracker-stats">
      {APP_STATUSES.map(status => <button key={status} className="th-tracker-stat" data-status={status} aria-pressed={filter === status}
        onClick={() => setFilter(current => current === status ? 'All' : status)}>
        <strong>{counts[status]}</strong><span>{status}</span>
      </button>)}
    </div>

    <form className="th-tracker-add" onSubmit={event => { event.preventDefault(); add() }}>
      <input value={company} onChange={e => setCompany(e.target.value)} maxLength={120} placeholder="Company" aria-label="Company" />
      <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder={role || 'Role'} aria-label="Role" />
      <input value={link} onChange={e => setLink(e.target.value)} maxLength={2000} placeholder="Job link (optional)" aria-label="Job link" aria-invalid={!linkOk} />
      <button className="th-btn th-btn-primary" type="submit" disabled={!company.trim() || !linkOk}><Plus size={15} /> Add</button>
    </form>

    {!apps.length && <div className="th-empty"><ListChecks size={20} /><p>Track every application here: status, link and notes. Anything in <strong>Applied</strong> for {FOLLOW_UP_DAYS}+ days gets flagged for a follow-up.</p></div>}

    {shown.length > 0 && <ul className="th-tracker-list">
      {shown.map(app => {
        const stale = needsFollowUp(app, now)
        const days = Math.floor((now - app.updatedAt) / 86_400_000)
        return <li key={app.id} className="th-tracker-row" data-status={app.status}>
          <div className="th-tracker-main">
            <strong>{app.company}</strong>
            <span>{app.role}</span>
            <small>{days === 0 ? 'today' : `${days}d in ${app.status}`}{stale && <em className="th-tracker-flag"><BellRing size={11} /> follow up</em>}</small>
          </div>
          <select value={app.status} aria-label={`Status for ${app.company}`} onChange={e => patch(app.id, { status: e.target.value as AppStatus })}>
            {APP_STATUSES.map(s => <option key={s}>{s}</option>)}
          </select>
          <input className="th-tracker-notes" value={app.notes} maxLength={500} placeholder="Notes: recruiter, next step…" aria-label={`Notes for ${app.company}`}
            onChange={e => patch(app.id, { notes: e.target.value })} />
          <div className="th-tracker-actions">
            {app.url && webUrl(app.url) && <button className="th-icon" title="Open posting" aria-label="Open posting" onClick={() => onOpen(app.url)}><ExternalLink size={14} /></button>}
            <button className="th-icon" title="Remove" aria-label={`Remove ${app.company}`} onClick={() => setApps(current => current.filter(a => a.id !== app.id))}><Trash2 size={14} /></button>
          </div>
        </li>
      })}
    </ul>}

    {apps.length > 0 && <div className="th-actions">
      <button className="th-btn" onClick={() => void exportCsv()}><Download size={14} /> Export CSV</button>
      {filter !== 'All' && <button className="th-btn" onClick={() => setFilter('All')}>Show all</button>}
      <span className="th-note" role="status">{message}</span>
    </div>}
  </section>
}
