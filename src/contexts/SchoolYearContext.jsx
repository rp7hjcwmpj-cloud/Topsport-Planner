import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

const SchoolYearContext = createContext(null)

const STORAGE_KEY = 'planner_active_year'

export function SchoolYearProvider({ children }) {
  const { userRole, effectiveSchoolId } = useAuth()
  const [schoolYears, setSchoolYears]     = useState([])
  const [activeYearId, setActiveYearId]   = useState(() => localStorage.getItem(STORAGE_KEY) ?? null)
  const [activeYear, setActiveYearData]   = useState(null)
  const [loading, setLoading]             = useState(true)

  // Load school years whenever the school changes
  useEffect(() => {
    if (!effectiveSchoolId) {
      setSchoolYears([])
      setActiveYearData(null)
      setLoading(false)
      return
    }

    supabase
      .from('school_years')
      .select('*')
      .eq('school_id', effectiveSchoolId)
      .order('year_from', { ascending: false })
      .then(({ data }) => {
        const years = data ?? []
        setSchoolYears(years)

        // If stored id is still valid, use it; otherwise pick first
        const storedId = localStorage.getItem(STORAGE_KEY)
        const match = years.find(y => y.id === storedId)
        const chosen = match ?? years[0] ?? null
        setActiveYearData(chosen)
        if (chosen) {
          setActiveYearId(chosen.id)
          localStorage.setItem(STORAGE_KEY, chosen.id)
        }
        setLoading(false)
      })
  }, [effectiveSchoolId])

  function switchYear(id) {
    const year = schoolYears.find(y => y.id === id)
    if (!year) return
    setActiveYearId(id)
    setActiveYearData(year)
    localStorage.setItem(STORAGE_KEY, id)
  }

  async function createYear(label, year_from, year_to) {
    const { data, error } = await supabase
      .from('school_years')
      .insert({ school_id: effectiveSchoolId, label, year_from, year_to })
      .select()
      .single()
    if (error) throw error
    const updated = [data, ...schoolYears]
    setSchoolYears(updated)
    switchYear(data.id)
    return data
  }

  async function updateYear(id, fields) {
    const { data, error } = await supabase
      .from('school_years')
      .update(fields)
      .eq('id', id)
      .select()
      .single()
    if (error) throw error
    const updated = schoolYears.map(y => y.id === id ? data : y)
    setSchoolYears(updated)
    if (activeYearId === id) setActiveYearData(data)
    return data
  }

  async function deleteYear(id) {
    const { error } = await supabase.from('school_years').delete().eq('id', id)
    if (error) throw error
    const updated = schoolYears.filter(y => y.id !== id)
    setSchoolYears(updated)
    if (activeYearId === id) {
      const next = updated[0] ?? null
      setActiveYearData(next)
      setActiveYearId(next?.id ?? null)
      if (next) localStorage.setItem(STORAGE_KEY, next.id)
      else localStorage.removeItem(STORAGE_KEY)
    }
  }

  return (
    <SchoolYearContext.Provider value={{
      schoolYears,
      activeYear,
      activeYearId,
      loading,
      switchYear,
      createYear,
      updateYear,
      deleteYear,
    }}>
      {children}
    </SchoolYearContext.Provider>
  )
}

export const useSchoolYear = () => {
  const ctx = useContext(SchoolYearContext)
  if (!ctx) throw new Error('useSchoolYear must be used within SchoolYearProvider')
  return ctx
}
