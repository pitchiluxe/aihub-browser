/**
 * Job boards and the job-application tracker model for Tech Hub's Job search.
 * Pure data and helpers, so they can be tested without rendering the page.
 */

export type JobBoard = { name: string; note: string; url: string; featured?: boolean }

const qs = (params: Record<string, string>) => new URLSearchParams(params).toString()

/** Hiring Cafe keeps its whole search in one JSON `searchState` parameter. */
export function hiringCafeUrl(role: string) {
  const query = role.trim()
  return query
    ? `https://hiringcafe.com/?${qs({ searchState: JSON.stringify({ searchQuery: query }) })}`
    : 'https://hiringcafe.com/'
}

export function jobBoards(role: string, location: string): JobBoard[] {
  const where = location.trim()
  const loc = (key: string): Record<string, string> => (where ? { [key]: where } : {})
  return [
    { name: 'Hiring Cafe', featured: true, note: 'Listings pulled straight from company career pages — no reposts, no ghost jobs.', url: hiringCafeUrl(role) },
    { name: 'LinkedIn Jobs', note: 'Largest network; filter by Easy Apply and date posted.', url: `https://www.linkedin.com/jobs/search/?${qs({ keywords: role, ...loc('location') })}` },
    { name: 'Indeed', note: 'Broadest listing volume across company sizes.', url: `https://www.indeed.com/jobs?${qs({ q: role, ...loc('l') })}` },
    { name: 'Dice', note: 'Tech-only board, strong for contract and cleared roles.', url: `https://www.dice.com/jobs?${qs({ q: role, ...loc('location') })}` },
    { name: 'Google Jobs', note: 'Aggregates listings from many boards at once.', url: `https://www.google.com/search?${qs({ q: `${role} jobs${where ? ` ${where}` : ''}`, ibp: 'htl;jobs' })}` },
    { name: 'Wellfound', note: 'Startup roles with salary and equity shown up front.', url: `https://wellfound.com/jobs?${qs({ q: role })}` },
    { name: 'We Work Remotely', note: 'Remote-first roles worldwide.', url: `https://weworkremotely.com/remote-jobs/search?${qs({ term: role })}` },
    { name: 'USAJOBS', note: 'US federal government IT and cyber roles.', url: `https://www.usajobs.gov/Search/Results?${qs({ k: role, ...loc('l') })}` },
  ]
}

export const APP_STATUSES = ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'] as const
export type AppStatus = typeof APP_STATUSES[number]

export type JobApplication = {
  id: string
  company: string
  role: string
  url: string
  status: AppStatus
  /** When the status last changed, ms since epoch. */
  updatedAt: number
  createdAt: number
  notes: string
}

const DAY = 86_400_000
/** An application sitting in Applied this long without news deserves a follow-up note. */
export const FOLLOW_UP_DAYS = 7

export function needsFollowUp(app: JobApplication, now = Date.now()) {
  return app.status === 'Applied' && now - app.updatedAt >= FOLLOW_UP_DAYS * DAY
}

export function isJobApplications(value: unknown): value is JobApplication[] {
  return Array.isArray(value) && value.every(item => !!item && typeof item === 'object'
    && typeof item.id === 'string' && typeof item.company === 'string' && typeof item.role === 'string'
    && typeof item.url === 'string' && typeof item.notes === 'string'
    && (APP_STATUSES as readonly string[]).includes(item.status)
    && Number.isFinite(item.updatedAt) && Number.isFinite(item.createdAt))
}

function csvCell(value: string) {
  // Leading = + - @ would run as a formula when the file is opened in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function applicationsCsv(apps: JobApplication[]) {
  const date = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const rows = apps.map(a => [a.company, a.role, a.status, date(a.createdAt), date(a.updatedAt), a.url, a.notes].map(csvCell).join(','))
  return ['Company,Role,Status,Added,Last update,Link,Notes', ...rows].join('\r\n')
}
