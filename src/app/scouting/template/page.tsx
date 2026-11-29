"use client"

import React, { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { DashboardLayout } from '@/components/DashboardLayout'
import { useAppData } from '@/components/AppDataProvider'
import { useAuth } from '@/components/AuthProvider'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  FileText,
  Plus,
  Trash2,
  Printer,
  Type,
  CheckSquare,
  AlignLeft,
  Sliders,
  ListTodo,
  Eye,
  EyeOff,
  MoreVertical,
  Copy,
  Image,
  GripVertical,
  Download,
  Upload,
  ChevronLeft,
  Save,
  FolderPlus
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { supabase } from '@/lib/supabase'

type QuestionType = 'text' | 'number' | 'multiple-choice' | 'checkbox' | 'scale' | 'long-text' | 'image' | 'field'

interface Question {
  id: string
  text: string
  type: QuestionType
  options?: string[]
  scaleMin?: number
  scaleMax?: number
  mandatory?: boolean
}

interface ScoutingTemplateRecord {
  id: string
  name: string
  content: { questions?: Question[] } | null
  created_at?: string
}

const MANDATORY_FIELDS: Question[] = [
  { id: 'mandatory-team-name', text: 'Team Name', type: 'text', mandatory: true },
  { id: 'mandatory-team-number', text: 'Team Number', type: 'number', mandatory: true },
  { id: 'mandatory-event-name', text: 'Event Name', type: 'text', mandatory: true }
]

export default function ScoutingSheetPage() {
  const router = useRouter()
  const { team, currentSeason } = useAppData()
  const { user } = useAuth()

  const [templates, setTemplates] = useState<ScoutingTemplateRecord[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('new')
  const [templateName, setTemplateName] = useState<string>('Match Scouting')
  const [questions, setQuestions] = useState<Question[]>(MANDATORY_FIELDS)
  const [previewMode, setPreviewMode] = useState(false)
  const [showQuestionType, setShowQuestionType] = useState(false)
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false)
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null)
  const [saving, setSaving] = useState(false)
  const initialLoadRef = React.useRef(true)

  const applyTemplateToEditor = useCallback((tpl: ScoutingTemplateRecord | null) => {
    if (!tpl) {
      setSelectedTemplateId('new')
      setTemplateName('New Scouting Template')
      setQuestions(MANDATORY_FIELDS)
      setHasUnsavedChanges(false)
      return
    }
    setSelectedTemplateId(tpl.id)
    setTemplateName(tpl.name || 'Match Scouting')
    const customQuestions = (tpl.content?.questions || []).filter((q: Question) => !q.mandatory)
    setQuestions([...MANDATORY_FIELDS, ...customQuestions])
    setHasUnsavedChanges(false)
  }, [])

  // Load all templates for this team & season
  useEffect(() => {
    const loadTemplates = async () => {
      try {
        if (team?.id && currentSeason?.id) {
          const { data, error } = await supabase
            .from('scouting_templates')
            .select('id, name, content, created_at')
            .eq('team_id', team.id)
            .eq('season_id', currentSeason.id)
            .order('created_at', { ascending: true })

          if (!error && data && data.length > 0) {
            setTemplates(data)
            applyTemplateToEditor(data[0])
          } else {
            setTemplates([])
            applyTemplateToEditor(null)
          }
        } else {
          setQuestions(MANDATORY_FIELDS)
        }
      } catch (err) {
        console.error('Failed to load templates:', err)
        setQuestions(MANDATORY_FIELDS)
      } finally {
        initialLoadRef.current = false
      }
    }

    loadTemplates()
  }, [team?.id, currentSeason?.id, applyTemplateToEditor])

  const handleSelectTemplate = (value: string) => {
    const switchFn = () => {
      if (value === 'new') {
        applyTemplateToEditor(null)
        setHasUnsavedChanges(true)
      } else {
        const found = templates.find((t) => t.id === value) || null
        applyTemplateToEditor(found)
      }
    }
    handleNavigationAttempt(switchFn)
  }

  const handleDuplicateTemplate = () => {
    const cloneFn = () => {
      setSelectedTemplateId('new')
      setTemplateName(`${templateName} (Copy)`)
      setHasUnsavedChanges(true)
      toast.info('Duplicated into a new template — click Save to store it independently.')
    }
    handleNavigationAttempt(cloneFn)
  }

  const validateQuestions = (): string | null => {
    if (!templateName.trim()) {
      return 'Please enter a template name.'
    }

    const blankQuestion = questions.find((q) => !q.mandatory && !q.text.trim())
    if (blankQuestion) {
      const idx = questions.findIndex(q => q.id === blankQuestion.id)
      return `Question ${idx + 1} is blank. Please enter question text.`
    }

    const invalidOptions = questions.find(q =>
      (q.type === 'multiple-choice' || q.type === 'checkbox') &&
      (!q.options || q.options.filter(o => o.trim()).length === 0)
    )
    if (invalidOptions) {
      const idx = questions.findIndex(q => q.id === invalidOptions.id)
      return `Question ${idx + 1} needs at least one option.`
    }

    return null
  }

  const handleSave = async () => {
    const validationError = validateQuestions()
    if (validationError) {
      toast.error(validationError)
      return
    }

    if (!team?.id || !currentSeason?.id) {
      toast.error('Team or season context missing')
      return
    }

    setSaving(true)
    try {
      const customQuestions = questions.filter(q => !q.mandatory)

      if (selectedTemplateId === 'new') {
        // Insert a brand-new independent template
        const { data: inserted, error } = await supabase
          .from('scouting_templates')
          .insert({
            team_id: team.id,
            season_id: currentSeason.id,
            name: templateName.trim(),
            content: { questions: customQuestions },
            created_by: user?.id,
            updated_by: user?.id
          })
          .select('id, name, content, created_at')
          .single()

        if (error) {
          console.error('Failed to create template:', error)
          toast.error('Failed to save new template')
          return
        }

        if (inserted) {
          setTemplates(prev => [...prev, inserted])
          setSelectedTemplateId(inserted.id)
        }
      } else {
        // Update only the currently selected template
        const { data: updated, error } = await supabase
          .from('scouting_templates')
          .update({
            name: templateName.trim(),
            content: { questions: customQuestions },
            updated_by: user?.id
          })
          .eq('id', selectedTemplateId)
          .select('id, name, content, created_at')
          .single()

        if (error) {
          console.error('Failed to update template:', error)
          toast.error('Failed to save template')
          return
        }

        if (updated) {
          setTemplates(prev => prev.map(t => (t.id === updated.id ? updated : t)))
        }
      }

      setHasUnsavedChanges(false)
      toast.success('Template saved successfully')
    } catch (err) {
      console.error('Failed to save template:', err)
      toast.error('Failed to save template')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteTemplate = async () => {
    if (selectedTemplateId === 'new') return
    if (!confirm(`Delete template "${templateName}"? Existing scouting responses will remain intact.`)) return

    const { error } = await supabase
      .from('scouting_templates')
      .delete()
      .eq('id', selectedTemplateId)

    if (error) {
      toast.error('Failed to delete template')
      return
    }

    const remaining = templates.filter(t => t.id !== selectedTemplateId)
    setTemplates(remaining)
    applyTemplateToEditor(remaining[0] || null)
    toast.success('Template deleted')
  }

  const addQuestion = (type: QuestionType = 'text') => {
    setQuestions(prev => [
      ...prev,
      {
        id: crypto?.randomUUID?.() || String(Date.now()),
        text: '',
        type,
        options: type === 'multiple-choice' || type === 'checkbox' ? [''] : undefined
      }
    ])
    setShowQuestionType(false)
    if (!initialLoadRef.current) setHasUnsavedChanges(true)
  }

  const updateQuestion = (id: string, updates: Partial<Question>) => {
    setQuestions(prev => prev.map(q => {
      if (q.id === id && q.mandatory) return q
      return q.id === id ? { ...q, ...updates } : q
    }))
    if (!initialLoadRef.current) setHasUnsavedChanges(true)
  }

  const removeQuestion = (id: string) => {
    setQuestions(prev => prev.filter(q => q.id !== id || q.mandatory))
    if (!initialLoadRef.current) setHasUnsavedChanges(true)
  }

  const duplicateQuestion = (id: string) => {
    const q = questions.find(x => x.id === id)
    if (q) {
      const newQ = { ...q, id: crypto?.randomUUID?.() || String(Date.now()) }
      setQuestions(prev => [...prev, newQ])
    }
    if (!initialLoadRef.current) setHasUnsavedChanges(true)
  }

  const handleNavigationAttempt = (navigationFn: () => void) => {
    if (hasUnsavedChanges) {
      setPendingNavigation(() => navigationFn)
      setShowUnsavedDialog(true)
    } else {
      navigationFn()
    }
  }

  const handleSaveAndNavigate = async () => {
    await handleSave()
    setShowUnsavedDialog(false)
    if (pendingNavigation) {
      pendingNavigation()
      setPendingNavigation(null)
    }
  }

  const handleNavigateWithoutSaving = () => {
    setShowUnsavedDialog(false)
    setHasUnsavedChanges(false)
    if (pendingNavigation) {
      pendingNavigation()
      setPendingNavigation(null)
    }
  }

  const handleCancelNavigation = () => {
    setShowUnsavedDialog(false)
    setPendingNavigation(null)
  }

  const handleDragStart = (index: number) => {
    if (!questions[index].mandatory) {
      setDraggedIndex(index)
    }
  }

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault()
    if (questions[index].mandatory) return

    if (draggedIndex !== null && draggedIndex !== index) {
      const newQuestions = [...questions]
      const draggedItem = newQuestions[draggedIndex]
      newQuestions.splice(draggedIndex, 1)
      newQuestions.splice(index, 0, draggedItem)

      setQuestions(newQuestions)
      setDraggedIndex(index)
      if (!initialLoadRef.current) setHasUnsavedChanges(true)
    }
  }

  const handleDragEnd = () => {
    setDraggedIndex(null)
  }

  const printPreviewKey = `scouting_sheet_print_preview_${team?.team_number || 'anonymous'}`

  const openPrintPreview = () => {
    try {
      localStorage.setItem(printPreviewKey, JSON.stringify({ questions, team: team?.team_number || null }))
      window.open('/scouting/template/print', '_blank')
    } catch (err) {
      console.error('Failed to open print preview', err)
    }
  }

  const exportTemplate = () => {
    try {
      const exportData = {
        version: '1.0',
        name: templateName,
        exportedAt: new Date().toISOString(),
        teamNumber: team?.team_number || null,
        questions: questions.filter(q => !q.mandatory)
      }

      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${templateName.toLowerCase().replace(/\s+/g, '_')}_${team?.team_number || 'team'}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Failed to export template', err)
    }
  }

  const importTemplate = () => {
    try {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'application/json,.json'
      input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0]
        if (!file) return

        try {
          const text = await file.text()
          const importedData = JSON.parse(text)

          if (!importedData.questions || !Array.isArray(importedData.questions)) {
            alert('Invalid template file: missing questions array')
            return
          }

          if (importedData.name) setTemplateName(importedData.name)
          setQuestions([...MANDATORY_FIELDS, ...importedData.questions])
          setHasUnsavedChanges(true)
        } catch (err) {
          console.error('Failed to parse template file', err)
          alert('Failed to import template: Invalid JSON file')
        }
      }
      input.click()
    } catch (err) {
      console.error('Failed to import template', err)
    }
  }

  const leftActions = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => handleNavigationAttempt(() => router.push('/scouting'))}
      className="gap-1"
    >
      <ChevronLeft className="h-4 w-4" />
    </Button>
  )

  const actions = (
    <div className="flex items-center gap-2 flex-wrap">
      {/* Template Switcher */}
      <Select value={selectedTemplateId} onValueChange={handleSelectTemplate}>
        <SelectTrigger className="w-48 h-9">
          <SelectValue placeholder="Select template..." />
        </SelectTrigger>
        <SelectContent>
          {templates.map((tpl) => (
            <SelectItem key={tpl.id} value={tpl.id}>
              {tpl.name}
            </SelectItem>
          ))}
          <SelectItem value="new">+ Create New Template</SelectItem>
        </SelectContent>
      </Select>

      {selectedTemplateId !== 'new' && (
        <Button onClick={handleDuplicateTemplate} variant="outline" size="sm" className="gap-1" title="Duplicate as a separate template">
          <FolderPlus className="h-4 w-4" />
          <span className="hidden lg:inline">Clone</span>
        </Button>
      )}

      {/* Desktop: All buttons visible */}
      <div className="hidden md:flex items-center
