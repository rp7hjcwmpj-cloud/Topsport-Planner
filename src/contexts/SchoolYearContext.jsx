import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

const SchoolYearContext = createContext(null)

const STORAGE_KEY = 'planner_active_year'

function leesOpslag() { try { return localStorage.getItem(STORAGE_KEY) } catch { return null } }
function schrijfOpslag(id) { try { id ? localStorage.setItem(STORAGE_KEY, id) : localStorage.removeItem(STORAGE_KEY) } catch { /* privé-venster */ } }
const vandaag = () => new Date().toISOString().slice(0, 10)

/**
 * Schooljaren.
 * - huidigJaar: het jaar waarin de school werkt (school_years.huidig). Wie geen
 *   recht Instellingen heeft, werkt altijd in dit jaar.
 * - activeYear: het jaar dat je bekijkt. Met het recht Instellingen kun je een
 *   ander (ouder) jaar openen; die keuze onthoudt de browser.
 * - alleenBekijken: het bekeken jaar is afgesloten (archief).
 * - leerlingJaren: bij een ander jaar dan het huidige de vastgelegde klas,
 *   leerjaar, onderwijssoort en vakken per leerling (student_id → rij).
 */
export function SchoolYearProvider({ children }) {
  const { effectiveSchoolId, heeftRecht, userRole } = useAuth()
  const magWisselen = !!userRole && heeftRecht('instellingen')
  const [schoolYears, setSchoolYears] = useState([])
  const [gekozenId, setGekozenId]     = useState(() => leesOpslag())
  const [loading, setLoading]         = useState(true)
  const [leerlingJaren, setLeerlingJaren] = useState({})

  const laad = useCallback(async () => {
    if (!effectiveSchoolId) { setSchoolYears([]); setLoading(false); return }
    const { data } = await supabase.from('school_years').select('*')
      .eq('school_id', effectiveSchoolId).order('year_from', { ascending: false })
    setSchoolYears(data ?? [])
    setLoading(false)
  }, [effectiveSchoolId])
  useEffect(() => { laad() }, [laad])

  // Het huidige jaar: gemarkeerd, anders het jaar met vandaag erin, anders het nieuwste
  const huidigJaar = useMemo(() => {
    const v = vandaag()
    return schoolYears.find(y => y.huidig)
      ?? schoolYears.find(y => y.year_from && y.year_to && v >= y.year_from && v <= y.year_to)
      ?? schoolYears[0] ?? null
  }, [schoolYears])

  const activeYear = useMemo(() => {
    if (!magWisselen) return huidigJaar
    return schoolYears.find(y => y.id === gekozenId) ?? huidigJaar
  }, [magWisselen, schoolYears, gekozenId, huidigJaar])
  const activeYearId = activeYear?.id ?? null
  const isHuidig = !!activeYear && activeYear.id === huidigJaar?.id
  const alleenBekijken = !!activeYear?.afgesloten

  // Vastgelegde klassen en vakken van een ander jaar dan het huidige
  useEffect(() => {
    if (!activeYearId || isHuidig) { setLeerlingJaren({}); return }
    supabase.from('leerling_jaren').select('*').eq('school_year_id', activeYearId)
      .then(({ data }) => setLeerlingJaren(Object.fromEntries((data ?? []).map(r => [r.student_id, r]))))
  }, [activeYearId, isHuidig])

  // Leerlingen met de klas, het leerjaar, de onderwijssoort en de vakken van het bekeken jaar
  const metJaar = useCallback((lijst) => {
    if (isHuidig || !lijst) return lijst
    return lijst.map(s => {
      const j = leerlingJaren[s.id]
      return j ? { ...s, klass: j.klass, year: j.year, onderwijssoort: j.onderwijssoort, vakken: j.vakken ?? s.vakken, vakken_per_periode: j.vakken_per_periode ?? s.vakken_per_periode } : s
    })
  }, [isHuidig, leerlingJaren])

  function switchYear(id) {
    if (!schoolYears.some(y => y.id === id)) return
    setGekozenId(id)
    schrijfOpslag(id)
  }
  const terugNaarHuidig = () => { setGekozenId(null); schrijfOpslag(null) }

  async function createYear(label, year_from, year_to) {
    const { data, error } = await supabase.from('school_years')
      .insert({ school_id: effectiveSchoolId, label, year_from, year_to }).select().single()
    if (error) throw error
    await laad()
    return data
  }

  async function updateYear(id, fields) {
    const { data, error } = await supabase.from('school_years').update(fields).eq('id', id).select().single()
    if (error) throw error
    await laad()
    return data
  }

  async function deleteYear(id) {
    const { error } = await supabase.from('school_years').delete().eq('id', id)
    if (error) throw error
    if (gekozenId === id) terugNaarHuidig()
    await laad()
  }

  async function rpc(naam, args) {
    const { data, error } = await supabase.rpc(naam, args)
    if (error) throw error
    await laad()
    return data
  }
  const vastleggen = (id) => rpc('schooljaar_vastleggen', { p_jaar: id })
  const maakHuidig = (id) => rpc('schooljaar_huidig', { p_jaar: id })
  const afsluiten  = (id, afgesloten = true) => rpc('schooljaar_afsluiten', { p_jaar: id, p_afgesloten: afgesloten })

  return (
    <SchoolYearContext.Provider value={{
      schoolYears, activeYear, activeYearId, huidigJaar, isHuidig, alleenBekijken, magWisselen, loading,
      leerlingJaren, metJaar,
      switchYear, terugNaarHuidig, createYear, updateYear, deleteYear, vastleggen, maakHuidig, afsluiten, herlaad: laad,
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
