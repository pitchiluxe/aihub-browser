import { describe, expect, it } from 'vitest'
import { applicationsCsv, hiringCafeUrl, isJobApplications, jobBoards, needsFollowUp, type JobApplication } from './jobBoards'

const app = (patch: Partial<JobApplication> = {}): JobApplication => ({
  id: '1', company: 'Acme', role: 'SOC Analyst', url: '', status: 'Applied', createdAt: 0, updatedAt: 0, notes: '', ...patch,
})

describe('job boards', () => {
  it('puts Hiring Cafe first with the role in its search state', () => {
    const boards = jobBoards('Cloud Engineer', '')
    expect(boards[0].name).toBe('Hiring Cafe')
    const url = new URL(boards[0].url)
    expect(url.hostname).toBe('hiringcafe.com')
    expect(JSON.parse(url.searchParams.get('searchState')!)).toEqual({ searchQuery: 'Cloud Engineer' })
    expect(hiringCafeUrl('  ')).toBe('https://hiringcafe.com/')
  })

  it('passes location only to boards that take one', () => {
    const boards = jobBoards('SOC Analyst', 'Austin, TX')
    expect(new URL(boards.find(b => b.name === 'Indeed')!.url).searchParams.get('l')).toBe('Austin, TX')
    expect(boards.every(b => new URL(b.url).protocol === 'https:')).toBe(true)
    expect(new Set(boards.map(b => b.name)).size).toBe(boards.length)
  })
})

describe('application tracker', () => {
  it('flags applications left in Applied for a week', () => {
    const week = 7 * 86_400_000
    expect(needsFollowUp(app(), week)).toBe(true)
    expect(needsFollowUp(app(), week - 1)).toBe(false)
    expect(needsFollowUp(app({ status: 'Interview' }), week * 3)).toBe(false)
  })

  it('validates stored shapes', () => {
    expect(isJobApplications([app()])).toBe(true)
    expect(isJobApplications([{ ...app(), status: 'Ghosted' }])).toBe(false)
    expect(isJobApplications({})).toBe(false)
  })

  it('exports CSV safely', () => {
    const csv = applicationsCsv([app({ company: '=HYPERLINK("x")', notes: 'call, then "email"' })])
    const [header, row] = csv.split('\r\n')
    expect(header.startsWith('Company,Role,Status')).toBe(true)
    expect(row.startsWith(`"'=HYPERLINK(""x"")"`)).toBe(true)
    expect(row).toContain('"call, then ""email"""')
  })
})
