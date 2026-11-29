'use client'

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
