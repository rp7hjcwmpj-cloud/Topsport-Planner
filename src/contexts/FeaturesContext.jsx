import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

const FeaturesContext = createContext(null)

// Producten op het hoogste niveau — onderling aan/uit te zetten per school
export const FEATURE_PRODUCTS = [
  { key: 'plan_it',  label: '2Scool Plan-it' },
  { key: 'flow',     label: '2Scool Flow' },
  { key: 'grow',     label: '2Scool Grow' },
  { key: 'ptacheck', label: '2Scool PTAcheck' },
  { key: 'miles',    label: '2Scool Miles' },
]

// Modules per product — alleen relevant zolang het bijbehorende product aan staat
export const FEATURE_MODULES = {
  plan_it: [
    { key: 'planner_leerlingen', label: 'Planner & Leerlingen' },
    { key: 'huiswerk',           label: 'Huiswerkplanner' },
    { key: 'coachgesprek',       label: 'Coachgesprek' },
  ],
}

// Platte lijst van alle bekende features met hun standaard (aan)
export const ALL_FEATURES = [
  ...FEATURE_PRODUCTS,
  ...Object.values(FEATURE_MODULES).flat(),
]

export function FeaturesProvider({ children }) {
  const { effectiveSchoolId } = useAuth()
  const [features, setFeatures] = useState({})
  const [loading, setLoading]   = useState(true)

  useEffect(() => {
    if (!effectiveSchoolId) {
      // Geen school → alles aan (superadmin zonder school, of laadmoment)
      setFeatures(Object.fromEntries(ALL_FEATURES.map(f => [f.key, true])))
      setLoading(false)
      return
    }

    setLoading(true)
    supabase
      .from('school_features')
      .select('feature, enabled')
      .eq('school_id', effectiveSchoolId)
      .then(({ data }) => {
        const map = Object.fromEntries(ALL_FEATURES.map(f => [f.key, true]))
        ;(data ?? []).forEach(row => { map[row.feature] = row.enabled })
        setFeatures(map)
        setLoading(false)
      })
  }, [effectiveSchoolId])

  function isEnabled(key) {
    return features[key] !== false
  }

  return (
    <FeaturesContext.Provider value={{ features, loading, isEnabled }}>
      {children}
    </FeaturesContext.Provider>
  )
}

export const useFeatures = () => {
  const ctx = useContext(FeaturesContext)
  if (!ctx) throw new Error('useFeatures must be used within FeaturesProvider')
  return ctx
}
