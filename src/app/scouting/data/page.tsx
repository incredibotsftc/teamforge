'use client'
//
import React, { useState, useEffect, useMemo, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { DashboardLayout } from '@/components/DashboardLayout'
import { useAppData } from '@/components/AppDataProvider'
import { createClient } from '@/lib/supabase/client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Download, Copy, ArrowLeft, Search, Table as TableIcon, Check, Loader2, X } from 'lucide-react'

interface ScoutingQuestion {
  id: string
  label: string
  type: string
}

interface ScoutingResponseRow {
  id: string
  created_at: string
  event_code?: string
  match_number?: string
  team_number?: number
  scouted_team_number?: number
  scouter_name?: string
  responses?: Record<string, any>
  answers?: Record<string, any>
  data?: Record<string, any>
  template_id?: string
}

function ScoutingDataContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { team, currentSeason } = useAppData()
  const supabase = useMemo(() => createClient(), [])

  const selectedSeason = Number(searchParams.get('season')) || currentSeason?.start_year || 2026

  const [entries, setEntries] = useState<ScoutingResponseRow[]>([])
  const [questions, setQuestions] = useState<ScoutingQuestion[]>([])
  const [teamFilter, setTeamFilter] = useState('')
  const [eventFilter, setEventFilter] = useState('ALL')
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(true)

  // Helper to extract JSON answers regardless of column naming (`responses`, `answers`, or `data`)
  const getPayload = (row: ScoutingResponseRow): Record<string, any> => {
    return row.responses || row.answers || row.data || {}
  }

  // Helper to extract scouted team number whether stored in a dedicated column or inside the JSON payload
  const getTeamNumber = (row: ScoutingResponseRow): string => {
    if (row.team_number != null) return String(row.team_number)
    if (row.scouted_team_number != null) return String(row.scouted_team_number)
    const payload = getPayload(row)
    const teamKey = Object.keys(payload).find((k) =>
      k.toLowerCase().includes('team_number') || k.toLowerCase().includes('team number')
    )
    return teamKey && payload[teamKey] != null ? String(payload[teamKey]) : ''
  }

  useEffect(() => {
    async function loadScoutingData() {
      if (!team?.id) return
      setLoading(true)

      // 1. Load all scouting templates for this team to build dynamic table columns
      const { data: templates } = await supabase
        .from('scouting_templates')
        .select('id, name, questions')
        .eq('team_id', team.id)

      if (templates && templates.length > 0) {
        const questionMap = new Map<string, ScoutingQuestion>()
        templates.forEach((tpl: any) => {
          ;(tpl.questions || []).forEach((q: ScoutingQuestion) => {
            if (q?.label && !questionMap.has(q.label)) {
              questionMap.set(q.label, q)
            }
          })
        })
        setQuestions(Array.from(questionMap.values()))
      }

      // 2. Load all manually entered scouting records from scouting_responses
      const { data: responseRows, error } = await supabase
        .from('scouting_responses')
        .select('*')
        .eq('team_id', team.id)
        .order('created_at', { ascending: false })

      if (error) {
        console.error('Error loading scouting_responses:', error)
      }

      setEntries(responseRows || [])
      setLoading(false)
    }

    loadScoutingData()
  }, [team?.id, selectedSeason, supabase])

  // Distinct event codes for the Event dropdown filter
  const uniqueEvents = useMemo(() => {
    const codes = new Set(entries.map((e) => e.event_code).filter(Boolean))
    return Array.from(codes) as string[]
  }, [entries])

  // Filtered entries by Team Number and Event
  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      const teamNum = getTeamNumber(entry)
      const matchesTeam =
        !teamFilter.trim() || teamNum.includes(teamFilter.trim())
      const matchesEvent =
        eventFilter === 'ALL' || entry.event_code === eventFilter
      return matchesTeam && matchesEvent
    })
  }, [entries, teamFilter, eventFilter])

  // Calculate numeric question averages when filtering by a specific team number
  const numericAverages = useMemo(() => {
    if (!teamFilter.trim() || filteredEntries.length === 0) return []

    return questions
      .filter((q) => q.type === 'number' || q.type === 'counter' || q.type === 'rating')
      .map((q) => {
        const vals = filteredEntries
          .map((entry) => {
            const payload = getPayload(entry)
            const raw = payload[q.id] ?? payload[q.label]
            const num = Number(raw)
            return raw !== '' && raw != null && !isNaN(num) ? num : null
          })
          .filter((v): v is number => v !== null)

        if (vals.length === 0) return null
        const avg = vals.reduce((sum, v) => sum + v, 0) / vals.length
        return { label: q.label, avg: avg.toFixed(1), count: vals.length }
      })
      .filter((item): item is { label: string; avg: string; count: number } => item !== null)
  }, [teamFilter, filteredEntries, questions])

  // Export filtered data to a CSV file (opens directly in Google Sheets or Excel)
  const handleExportCSV = () => {
    const headers = [
      'Event',
      'Match #',
      'Team #',
      'Scouter',
      'Submitted At',
      ...questions.map((q) => q.label),
    ]

    const rows = filteredEntries.map((entry) => {
      const payload = getPayload(entry)
      const baseCols = [
        entry.event_code || '',
        entry.match_number || '',
        getTeamNumber(entry),
        entry.scouter_name || '',
        new Date(entry.created_at).toLocaleString(),
      ]
      const answerCols = questions.map((q) => {
        const val = payload[q.id] ?? payload[q.label] ?? ''
        return Array.isArray(val) ? val.join('; ') : String(val)
      })
      return [...baseCols, ...answerCols]
    })

    const csvContent = [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute(
      'download',
      `FTC_${team?.team_number || 'Team'}_Scouting_${teamFilter ? `Team_${teamFilter}_` : ''}${selectedSeason}.csv`
    )
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  // Copy tab-separated values for instant Cmd+V paste into an open Google Sheet
  const handleCopyForSheets = async () => {
    const headers = ['Event', 'Match #', 'Team #', 'Scouter', ...questions.map((q) => q.label)]
    const rows = filteredEntries.map((entry) => {
      const payload = getPayload(entry)
      return [
        entry.event_code || '',
        entry.match_number || '',
        getTeamNumber(entry),
        entry.scouter_name || '',
        ...questions.map((q) => {
          const val = payload[q.id] ?? payload[q.label] ?? ''
          return Array.isArray(val) ? val.join('; ') : String(val)
        }),
      ]
    })

    const tsv = [headers, ...rows].map((r) => r.join('\t')).join('\n')
    await navigator.clipboard.writeText(tsv)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <ProtectedRoute>
      <DashboardLayout pageTitle="Scouting Data & Team Analysis" pageIcon={TableIcon}>
        <div className="space-y-6">
          {/* Top Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Button variant="ghost" size="sm" onClick={() => router.push('/scouting')}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Scouting
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-60">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Filter by Team # (e.g. 22664)"
                  value={teamFilter}
                  onChange={(e) => setTeamFilter(e.target.value)}
                  className="pl-8 pr-8"
                />
                {teamFilter && (
                  <button
                    type="button"
                    onClick={() => setTeamFilter('')}
                    className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                    aria-label="Clear team filter"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="ALL">All Events</option>
                {uniqueEvents.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>

              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyForSheets}
                disabled={filteredEntries.length === 0}
              >
                {copied ? <Check className="mr-2 h-4 w-4 text-green-500" /> : <Copy className="mr-2 h-4 w-4" />}
                {copied ? 'Copied for Sheets!' : 'Copy for Google Sheets'}
              </Button>

              <Button
                size="sm"
                onClick={handleExportCSV}
                disabled={filteredEntries.length === 0}
                className="btn-accent"
              >
                <Download className="mr-2 h-4 w-4" />
                Export CSV / Sheet
              </Button>
            </div>
          </div>

          {/* Team Performance Summary Banner when filtered to a team number */}
          {teamFilter.trim() && filteredEntries.length > 0 && (
            <Card className="border-primary/40 bg-primary/5">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      Team #{teamFilter} — Cross-Match Performance ({filteredEntries.length}{' '}
                      {filteredEntries.length === 1 ? 'Match' : 'Matches'} Scouted)
                    </CardTitle>
                    <CardDescription>
                      Click any team badge in the table below to switch teams, or clear the search box to view all entries.
                    </CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setTeamFilter('')}>
                    Show All Teams
                  </Button>
                </div>
                {numericAverages.length > 0 && (
                  <div className="flex flex-wrap gap-3 pt-2">
                    {numericAverages.map((stat) => (
                      <Badge key={stat.label} variant="secondary" className="px-3 py-1 text-xs">
                        Avg {stat.label}: <span className="ml-1 font-bold">{stat.avg}</span>
                      </Badge>
                    ))}
                  </div>
                )}
              </CardHeader>
            </Card>
          )}

          {/* Master Data Table */}
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b bg-muted/50 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Match</th>
                    <th className="px-4 py-3">Team #</th>
                    <th className="px-4 py-3">Scouter</th>
                    {questions.map((q) => (
                      <th key={q.id} className="px-4 py-3 whitespace-nowrap">
                        {q.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {loading ? (
                    <tr>
                      <td colSpan={4 + questions.length} className="p-8 text-center text-muted-foreground">
                        <div className="flex items-center justify-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Loading scouting entries...</span>
                        </div>
                      </td>
                    </tr>
                  ) : filteredEntries.length === 0 ? (
                    <tr>
                      <td colSpan={4 + questions.length} className="p-8 text-center text-muted-foreground">
                        {entries.length === 0
                          ? 'No scouting entries recorded yet for this team.'
                          : 'No scouting entries match your current filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredEntries.map((entry) => {
                      const payload = getPayload(entry)
                      const teamNum = getTeamNumber(entry)
                      return (
                        <tr key={entry.id} className="hover:bg-muted/30">
                          <td className="px-4 py-3 font-mono text-xs">{entry.event_code || '—'}</td>
                          <td className="px-4 py-3 font-medium">{entry.match_number || '—'}</td>
                          <td className="px-4 py-3">
                            {teamNum ? (
                              <Badge
                                variant="secondary"
                                className="cursor-pointer hover:bg-primary hover:text-primary-foreground"
                                onClick={() => setTeamFilter(teamNum)}
                              >
                                #{teamNum}
                              </Badge>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{entry.scouter_name || '—'}</td>
                          {questions.map((q) => {
                            const val = payload[q.id] ?? payload[q.label]
                            return (
                              <td key={q.id} className="px-4 py-3">
                                {Array.isArray(val) ? val.join(', ') : val != null && val !== '' ? String(val) : '—'}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  )
}

export default function ScoutingDataPage() {
  return (
    <Suspense
      fallback={
        <ProtectedRoute>
          <DashboardLayout pageTitle="Scouting Data & Team Analysis" pageIcon={TableIcon}>
            <Card>
              <CardContent className="p-8 flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin mr-2" />
                <span>Loading scouting data...</span>
              </CardContent>
            </Card>
          </DashboardLayout>
        </ProtectedRoute>
      }
    >
      <ScoutingDataContent />
    </Suspense>
  )
}
