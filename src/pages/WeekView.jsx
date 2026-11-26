import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useSchoolYear } from '../contexts/SchoolYearContext'
import { useFeatures } from '../contexts/FeaturesContext'
import AppBar from '../components/AppBar'
import { klasBalk, klasTekst } from '../lib/leerling'
import { vakKleur } from '../lib/vakKleur'
import PrintWeekplanning from '../components/PrintWeekplanning'
import VerlofAanvraagModal from '../components/VerlofAanvraagModal'
import { VERLOF_GEWIJZIGD } from '../lib/verlof'
import ToetsPlannen from '../components/ToetsPlannen'
import ToetsModal from '../components/ToetsModal'
import HuiswerkBalk, { useHuiswerk } from '../components/HuiswerkBalk'
import { ZiekModal } from '../components/ZiekTegel'
import { leesToetsNotitie, toetsDeel, toetsTijdTekst, slotTijden } from '../lib/toets'
import {
  MORNING_SLOTS, SCHOOL_SLOTS, EVENING_SLOTS, DAYS, COLORS, COLOR_ORDER,
  getMonday, addDays, formatDate, getWeekDates, getWeekNumber,
} from '../lib/slots'
import Icoon from '../components/Icoon'
import { leerlingFilter } from '../lib/toegang'

// ── Status afkortingen (badge in cel, behalve Toets = volledig label) ─────────
const STATUS_ABBR = {
  green:  'A',
  red:    'Tr',
  rose:   'O',
  blue:   'R',
  purple: 'W',
  yellow: 'Toets', // blijft volledige tekst
  orange: 'Toe',
}

// ── Weekend dag-definities ─────────────────────────────────────────────────────
const WEEKEND_DAYS = [
  { key: 'za', label: 'Za', fullLabel: 'Zaterdag' },
  { key: 'zo', label: 'Zo', fullLabel: 'Zondag'   },
]

// ── PWS 5-bolletjes (v16: onafhankelijke kleuren per bol) ─────────────────────
const PWS_DOT_COLORS = { r: '#DC3545', o: '#FD7E14', g: '#28A745' }
const PWS_DOT_LABELS = ['Start', 'Onderweg', 'Op de helft', 'Bijna klaar', 'Klaar']

/** Zet elke waarde om naar een 5-char string 'rrrrr' formaat */
function normalizePwsStr(v) {
  if (typeof v === 'string' && v.length === 5 && /^[rog]{5}$/.test(v)) return v
  return 'rrrrr'
}

/** Cycle de bol op positie idx: r→o→g→r */
function cycleDot(dots, idx) {
  const chars = Array.from(normalizePwsStr(dots))
  const CYCLE = { r: 'o', o: 'g', g: 'r' }
  chars[idx] = CYCLE[chars[idx]] ?? 'o'
  return chars.join('')
}

export default function WeekView() {
  const { user: gebruiker, userRole, effectiveSchoolId, heeftRecht } = useAuth()
  const { activeYearId, activeYear, isHuidig, alleenBekijken, metJaar } = useSchoolYear()
  const { isEnabled }        = useFeatures()
  const navigate             = useNavigate()

  const [alleLeerlingen, setStudents] = useState([])
  // In een ouder schooljaar: de klas, het leerjaar en de vakken van toen
  const students = useMemo(() => metJaar(alleLeerlingen), [alleLeerlingen, metJaar])
  const [studentId, setStudentId]     = useState(null)
  const [schoolPeriods, setSchoolPeriods] = useState([])
  // ?datum=YYYY-MM-DD (bijvoorbeeld vanuit het wijzigingslog) opent die week
  const [weekStart, setWeekStart]     = useState(() => {
    const d = new URLSearchParams(window.location.search).get('datum')
    return getMonday(d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date())
  })
  // Een ander schooljaar geopend? Begin dan in de eerste week van dat jaar
  useEffect(() => {
    if (isHuidig || !activeYear?.year_from) return
    const v = new Date().toISOString().slice(0, 10)
    if (activeYear.year_to && v >= activeYear.year_from && v <= activeYear.year_to) return
    setWeekStart(getMonday(new Date(`${activeYear.year_from}T12:00:00`)))
  }, [activeYear?.id, isHuidig])  // eslint-disable-line react-hooks/exhaustive-deps
  const [entries, setEntries]         = useState({})
  const [loading, setLoading]         = useState(false)
  const [saving, setSaving]           = useState(null)
  const [editMode, setEditMode]       = useState(false)
  const [showMorning, setShowMorning] = useState(false)
  const [showEvening, setShowEvening] = useState(false)
  const [showWeekend, setShowWeekend] = useState(false)

  const [statusHover, setStatusHover] = useState(null)
  const [showPrint, setShowPrint] = useState(false)
  const [toonToetsPlannen, setToonToetsPlannen] = useState(false)
  // ── Verlof: de leerling vraagt aan; na een beoordeling laadt het rooster opnieuw ──
  const [showVerlof, setShowVerlof] = useState(false)
  const [verlofTik, setVerlofTik]   = useState(0)
  const magVerlofAanvragen = userRole?.role === 'leerling' && !!userRole?.student_id
  // Ziek melden vanuit de planner (weekplanning-app)
  const magZiekMelden = heeftRecht('ziek_melden')
  const magVerlofInvoeren = heeftRecht('verlof_beoordelen')
  const [toonVerlofNamens, setToonVerlofNamens] = useState(false)
  const [toonZiek, setToonZiek] = useState(false)
  useEffect(() => {
    const herlaad = () => setVerlofTik(t => t + 1)
    window.addEventListener(VERLOF_GEWIJZIGD, herlaad)
    return () => window.removeEventListener(VERLOF_GEWIJZIGD, herlaad)
  }, [])

  // ── Leerling zoekbalk ─────────────────────────────────────────────────────
  const [stuSearch, setStuSearch]     = useState('')
  const [showStuList, setShowStuList] = useState(false)

  // ── PWS hover tooltip ─────────────────────────────────────────────────────
  const [hoveredPwsDot, setHoveredPwsDot] = useState(null) // dot index 0-4 | null

  // ── Maandweergave ─────────────────────────────────────────────────────────
  const [viewMode, setViewMode]         = useState('week') // 'week' | 'month'
  const [monthDate, setMonthDate]       = useState(() => {
    const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [monthEntries, setMonthEntries] = useState({}) // date → { u1: color, … }

  // ── 6-wekenweergave ───────────────────────────────────────────────────────
  const [weeksEntries, setWeeksEntries] = useState([{}, {}, {}, {}, {}, {}]) // per week: "date|slot" → entry

  // ── Standaard rooster ─────────────────────────────────────────────────────
  const [showRooster, setShowRooster]       = useState(false)
  const [defaultEntries, setDefaultEntries] = useState({}) // "dayIdx|slotId" → color
  const [savingDefault, setSavingDefault]   = useState(false)

  // ── Lesrooster (student_rooster) ──────────────────────────────────────────
  const [studentRooster, setStudentRooster] = useState({}) // "dayIdx|slotId" → { vak, status }

  // ── Huiswerkkaarten (ingepland vanuit de Huiswerkplanner, alleen-lezen) ────

  // ── Leerlingen laden ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!effectiveSchoolId) return
    supabase.from('students').select('id, name, onderwijssoort, klass, year, sport, pws_active, pws_status, vakken, vakken_per_periode, period_type_id')
      .eq('school_id', effectiveSchoolId).order('name')
      .then(async ({ data: alle }) => {
        // Een coördinator ziet hier alleen de gekoppelde klassen en leerlingen
        const mag = await leerlingFilter({ role: userRole?.role, userId: gebruiker?.id, schoolId: effectiveSchoolId })
        const data = (alle ?? []).filter(mag)
        if (data.length) {
          setStudents(data)
          // Vanuit het dashboard kan een leerling worden meegegeven (?leerling=…)
          const gevraagd = new URLSearchParams(window.location.search).get('leerling')
          setStudentId(
            userRole.role === 'leerling' && userRole.student_id
              ? userRole.student_id
              : data.some(s => s.id === gevraagd) ? gevraagd : data[0].id,
          )
        }
      })
  }, [effectiveSchoolId])

  // ── Schoolperiodes laden ──────────────────────────────────────────────────
  useEffect(() => {
    if (!effectiveSchoolId || !activeYearId) return
    supabase.from('school_periods')
      .select('id, name, date_from, date_to, period_type_id')
      .eq('school_id', effectiveSchoolId)
      .eq('school_year_id', activeYearId)
      .order('date_from')
      .then(({ data }) => setSchoolPeriods(data ?? []))
  }, [effectiveSchoolId, activeYearId])

  // ── Toetsweken uit de jaarplanner (Instellingen): als label op elke dag ───
  const [toetsweken, setToetsweken] = useState([])
  useEffect(() => {
    if (!effectiveSchoolId || !activeYearId) { setToetsweken([]); return }
    supabase.from('spec_days').select('name, date_from, date_to')
      .eq('school_id', effectiveSchoolId).eq('school_year_id', activeYearId).eq('type', 'toetsweek').order('date_from')
      .then(({ data }) => setToetsweken((data ?? []).filter(t => t.date_from)))
  }, [effectiveSchoolId, activeYearId])
  const toetsweekOp = (ds) => toetsweken.find(t => ds >= t.date_from && ds <= (t.date_to || t.date_from))

  // ── Rooster laden ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!studentId) return
    setLoading(true)
    const from = formatDate(weekStart)
    const to   = formatDate(addDays(weekStart, showWeekend ? 6 : 4))
    supabase.from('schedule_entries').select('date, slot_id, color, note, toets_begin, toets_minuten, onder_kleur')
      .eq('student_id', studentId).gte('date', from).lte('date', to)
      .then(({ data }) => {
        const map = {}
        data?.forEach(e => { map[`${e.date}|${e.slot_id}`] = e })
        setEntries(map)
        setLoading(false)
      })
  }, [studentId, weekStart, showWeekend, verlofTik])

  // ── Ziekmeldingen en Zermelo-lessen van deze week (uit de weekplanning-app) ──
  const [ziek, setZiek] = useState([])
  const [zermelo, setZermelo] = useState({})          // "datum|uur" → [les]
  useEffect(() => {
    if (!studentId) return
    const from = formatDate(weekStart)
    const to   = formatDate(addDays(weekStart, 6))
    supabase.from('ziekmeldingen').select('*').eq('student_id', studentId).lte('van', to)
      .then(({ data }) => setZiek((data ?? []).filter(z => (z.tot ?? z.van) >= from)))
    if (userRole?.role === 'display' || userRole?.role === 'ouder') { setZermelo({}); return }
    supabase.rpc('zermelo_voor_leerling', { p_student: studentId, p_van: from, p_tot: to })
      .then(({ data }) => {
        const map = {}
        ;(data ?? []).forEach(l => { (map[`${l.date}|${l.slot_id}`] ??= []).push(l) })
        setZermelo(map)
      })
  }, [studentId, weekStart, verlofTik])
  const ziekOp = (ds) => ziek.find(z => ds >= z.van && ds <= (z.tot ?? z.van))

  // ── Maandentries laden ────────────────────────────────────────────────────
  useEffect(() => {
    if (!studentId || viewMode !== 'month') return
    const year  = monthDate.getFullYear()
    const month = monthDate.getMonth()
    const firstDay  = new Date(year, month, 1)
    const lastDay   = new Date(year, month + 1, 0)
    const gridStart = getMonday(firstDay)
    // Extend grid end to the Friday on or after last day
    let gridEnd = new Date(lastDay)
    while (gridEnd.getDay() !== 5) gridEnd = new Date(gridEnd.getTime() + 86400000)

    supabase.from('schedule_entries').select('date, slot_id, color')
      .eq('student_id', studentId)
      .gte('date', formatDate(gridStart))
      .lte('date', formatDate(gridEnd))
      .like('slot_id', 'u%')
      .then(({ data }) => {
        // Per dag de status van elk lesuur: { 'YYYY-MM-DD': { u1: 'green', … } }
        const map = {}
        data?.forEach(e => {
          if (!e.color) return                        // alleen een opmerking, geen status
          if (!map[e.date]) map[e.date] = {}
          map[e.date][e.slot_id] = e.color
        })
        setMonthEntries(map)
      })
  }, [studentId, viewMode, monthDate])

  // ── 6-wekenentries laden ──────────────────────────────────────────────────
  useEffect(() => {
    if (!studentId || viewMode !== 'weeks') return
    const weekStarts = Array.from({ length: 6 }, (_, i) => addDays(weekStart, i * 7))
    const dateToWeek = {}
    weekStarts.forEach((ws, wi) => {
      getWeekDates(ws).forEach(d => { dateToWeek[formatDate(d)] = wi })
    })
    const from = formatDate(weekStarts[0])
    const to   = formatDate(addDays(weekStarts[5], 4))
    supabase.from('schedule_entries').select('date, slot_id, color, note, toets_begin, toets_minuten, onder_kleur')
      .eq('student_id', studentId).gte('date', from).lte('date', to)
      .then(({ data }) => {
        const buckets = Array.from({ length: 6 }, () => ({}))
        data?.forEach(e => {
          const wi = dateToWeek[e.date]
          if (wi !== undefined) buckets[wi][`${e.date}|${e.slot_id}`] = e
        })
        setWeeksEntries(buckets)
      })
  }, [studentId, weekStart, viewMode])

  // ── Lesrooster laden (student_rooster) ───────────────────────────────────
  useEffect(() => {
    if (!studentId) return
    supabase.from('student_rooster')
      .select('day_of_week, slot_id, vak, status')
      .eq('student_id', studentId)
      .then(({ data }) => {
        const map = {}
        data?.forEach(e => { map[`${e.day_of_week}|${e.slot_id}`] = { vak: e.vak, status: e.status } })
        setStudentRooster(map)
      })
  }, [studentId])

  // ── Standaard rooster laden (per leerling) ────────────────────────────────
  useEffect(() => {
    if (!studentId) return
    supabase.from('default_schedules')
      .select('day_of_week, slot_id, color')
      .eq('student_id', studentId)
      .then(({ data }) => {
        const map = {}
        data?.forEach(e => { map[`${e.day_of_week}|${e.slot_id}`] = e.color })
        setDefaultEntries(map)
      })
  }, [studentId])

  // ── Kleur selecteren ──────────────────────────────────────────────────────
  const handleColorSelect = useCallback(async (date, slotId, color) => {
    const key       = `${date}|${slotId}`
    const prevEntry = entries[key]                                    // voor revert
    const newColor  = prevEntry?.color === color ? null : color       // 2e klik = wissen

    // De opmerking blijft staan, behalve de vaste toets-opmerking als de toets
    // door een andere status wordt vervangen
    const wasToets = prevEntry?.color === 'yellow' && !!leesToetsNotitie(prevEntry?.note)
    const note = wasToets ? null : prevEntry?.note || null

    // Optimistische update
    setEntries(prev => {
      const next = { ...prev }
      newColor || note ? (next[key] = { date, slot_id: slotId, color: newColor, note }) : delete next[key]
      return next
    })
    setSaving(key)
    try {
      if (newColor || note) {
        // Kleur gewist maar er staat een opmerking: de rij blijft, zonder kleur
        const { data: { user } } = await supabase.auth.getUser()
        const { error } = await supabase.from('schedule_entries').upsert({
          student_id: studentId, date, slot_id: slotId, color: newColor, note,
          // Een andere status vervangt de toets: begintijd en duur vervallen
          toets_begin: null, toets_minuten: null, onder_kleur: null,
          updated_by: user?.id, updated_at: new Date().toISOString(),
        }, { onConflict: 'student_id,date,slot_id' })
        if (error) throw error
      } else {
        const { error } = await supabase.from('schedule_entries').delete()
          .eq('student_id', studentId).eq('date', date).eq('slot_id', slotId)
        if (error) throw error
      }
    } catch (err) {
      console.error('Opslaan mislukt:', err)
      // Revert optimistische update bij fout
      setEntries(prev => {
        const next = { ...prev }
        prevEntry ? (next[key] = prevEntry) : delete next[key]
        return next
      })
    } finally {
      setSaving(null)
    }
  }, [studentId, entries])

  // ── Toets inplannen, wijzigen of verwijderen (via het toetsvenster) ────────
  // Een toets is statuskleur "Toets" met een vaste opmerking, in elk uur dat hij
  // raakt. Het toetsvenster slaat zelf op (lib/toets.js); daarna laadt de week opnieuw.
  const [toetsVoor, setToetsVoor] = useState(null)   // { date, slot }

  // ── Opmerking bij een uur opslaan (bewerkstand, bij verlaten van het veld) ──
  const handleNoteSave = useCallback(async (date, slotId, tekst) => {
    const key       = `${date}|${slotId}`
    const prevEntry = entries[key]
    const note      = tekst.trim().slice(0, 200) || null
    if ((prevEntry?.note || null) === note) return                    // niets gewijzigd
    const color     = prevEntry?.color || null

    setEntries(prev => {
      const next = { ...prev }
      color || note ? (next[key] = { date, slot_id: slotId, color, note }) : delete next[key]
      return next
    })
    setSaving(key)
    try {
      if (color || note) {
        const { data: { user } } = await supabase.auth.getUser()
        const { error } = await supabase.from('schedule_entries').upsert({
          student_id: studentId, date, slot_id: slotId, color, note,
          updated_by: user?.id, updated_at: new Date().toISOString(),
        }, { onConflict: 'student_id,date,slot_id' })
        if (error) throw error
      } else {
        const { error } = await supabase.from('schedule_entries').delete()
          .eq('student_id', studentId).eq('date', date).eq('slot_id', slotId)
        if (error) throw error
      }
    } catch (err) {
      console.error('Opmerking opslaan mislukt:', err)
      setEntries(prev => {
        const next = { ...prev }
        prevEntry ? (next[key] = prevEntry) : delete next[key]
        return next
      })
    } finally {
      setSaving(null)
    }
  }, [studentId, entries])

  // ── Standaard rooster: cel klikken (cycleert null→groen→rood→blauw→null) ──
  // Statussen die het standaardrooster nooit overschrijft: toets, wedstrijd, toernooi, overig
  const BESCHERMDE_KLEUREN = ['yellow', 'purple', 'orange', 'rose']
  const DEFAULT_CYCLE = [null, 'green', 'red', 'blue']
  const handleDefaultSelect = useCallback((dayIdx, slotId) => {
    const key = `${dayIdx}|${slotId}`
    setDefaultEntries(prev => {
      const current = prev[key] ?? null
      const next = DEFAULT_CYCLE[(DEFAULT_CYCLE.indexOf(current) + 1) % DEFAULT_CYCLE.length]
      const updated = { ...prev }
      next !== null ? (updated[key] = next) : delete updated[key]
      return updated
    })
  }, [])

  // ── Standaard rooster: opslaan → template + entries voor heel schooljaar ──
  const saveDefaultSchedule = useCallback(async () => {
    setSavingDefault(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()

      // 1. Sla template op in default_schedules
      await supabase.from('default_schedules').delete().eq('student_id', studentId)
      const templateRows = Object.entries(defaultEntries).map(([key, color]) => {
        const [dayOfWeek, slotId] = key.split('|')
        return {
          student_id: studentId,
          day_of_week: parseInt(dayOfWeek),
          slot_id: slotId,
          color,
          updated_by: user?.id,
          updated_at: new Date().toISOString(),
        }
      })
      if (templateRows.length) {
        const { error } = await supabase.from('default_schedules').insert(templateRows)
        if (error) throw error
      }

      // 2. Genereer entries van vandaag t/m einde schooljaar
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const todayDate = formatDate(today)
      // Schooljaar eindigt ~30 juni; als we na aug zitten → volgend jaar
      const endYear = today.getMonth() >= 7 ? today.getFullYear() + 1 : today.getFullYear()
      const schoolEnd = new Date(endYear, 5, 30)

      // Verwijder de toekomstige entries van deze leerling, behalve wat bewust is
      // ingepland: een toets, wedstrijd, toernooi of overig, en elk uur met een
      // opmerking (zoals goedgekeurd verlof). Die blijven altijd staan.
      await supabase.from('schedule_entries')
        .delete()
        .eq('student_id', studentId)
        .gte('date', todayDate)
        .is('note', null)
        .not('color', 'in', `(${BESCHERMDE_KLEUREN.join(',')})`)

      // Wat er nu nog staat is beschermd: daar komt het standaardrooster niet overheen
      const beschermd = new Set()
      for (let van = 0; ; van += 1000) {
        const { data: rest, error } = await supabase.from('schedule_entries')
          .select('date, slot_id').eq('student_id', studentId).gte('date', todayDate)
          .order('date').order('slot_id').range(van, van + 999)
        if (error) throw error
        rest.forEach(r => beschermd.add(`${r.date}|${r.slot_id}`))
        if (rest.length < 1000) break
      }

      // Bouw entries op per week
      const entries = []
      let week = getMonday(today)
      while (week <= schoolEnd) {
        for (let d = 0; d < 5; d++) {
          const dayDate = addDays(week, d)
          if (dayDate < today) continue
          const ds = formatDate(dayDate)
          for (const [key, color] of Object.entries(defaultEntries)) {
            const [dayStr, slotId] = key.split('|')
            if (parseInt(dayStr) === d && !beschermd.has(`${ds}|${slotId}`)) {
              entries.push({
                student_id: studentId,
                date: ds,
                slot_id: slotId,
                color,
                updated_by: user?.id,
                updated_at: new Date().toISOString(),
              })
            }
          }
        }
        week = addDays(week, 7)
      }

      // Upsert in batches van 500
      for (let i = 0; i < entries.length; i += 500) {
        const { error } = await supabase.from('schedule_entries')
          .upsert(entries.slice(i, i + 500), { onConflict: 'student_id,date,slot_id' })
        if (error) throw error
      }

      // 3. Herlaad huidige week
      const from = formatDate(weekStart)
      const to   = formatDate(addDays(weekStart, 4))
      const { data } = await supabase.from('schedule_entries')
        .select('date, slot_id, color, note, toets_begin, toets_minuten, onder_kleur')
        .eq('student_id', studentId).gte('date', from).lte('date', to)
      const map = {}
      data?.forEach(e => { map[`${e.date}|${e.slot_id}`] = e })
      setEntries(map)

      setShowRooster(false)
    } catch (err) {
      console.error('Standaard rooster opslaan mislukt:', err)
      alert('Er ging iets mis bij het opslaan. Probeer het opnieuw.')
    } finally {
      setSavingDefault(false)
    }
  }, [studentId, defaultEntries, weekStart])

  // ── PWS status opslaan ────────────────────────────────────────────────────
  const handlePwsUpdate = useCallback(async (newStatus) => {
    if (!studentId) return
    // Optimistische update in locale state
    setStudents(prev => prev.map(s => s.id === studentId ? { ...s, pws_status: newStatus } : s))
    // Via een databasefunctie: zo kan ook een coach PWS zetten zonder verdere leerlinggegevens te wijzigen
    const { error } = await supabase.rpc('zet_pws_status', { p_student: studentId, p_status: newStatus })
    if (error) {
      console.error('PWS update mislukt:', error)
      // Terugdraaien: herlaad leerlingen
      supabase.from('students')
        .select('id, name, onderwijssoort, klass, year, sport, pws_active, pws_status, vakken, vakken_per_periode, period_type_id')
        .eq('school_id', effectiveSchoolId).order('name')
        .then(({ data }) => { if (data) setStudents(data) })
    }
  }, [studentId, effectiveSchoolId])

  // ── Berekeningen ──────────────────────────────────────────────────────────
  const weekDates = showWeekend
    ? [...getWeekDates(weekStart), addDays(weekStart, 5), addDays(weekStart, 6)]
    : getWeekDates(weekStart)
  const allDays  = showWeekend ? [...DAYS, ...WEEKEND_DAYS] : DAYS
  const weekNum      = getWeekNumber(weekStart)
  const todayStr     = formatDate(new Date())
  const selectedStu  = students.find(s => s.id === studentId)
  // Huiswerk zit in de planner zelf: de balk bovenaan en de kaartjes in de uren.
  // De leerling plant het zelf (slepen); anderen kijken mee.
  const magPlannenHw = ['leerling', 'superadmin'].includes(userRole?.role)
  const [hwSleepOver, setHwSleepOver] = useState(null)   // "datum|uur" waar nu een kaart boven hangt
  const hw = useHuiswerk({
    studentId, leerling: selectedStu, schoolId: effectiveSchoolId, weekStart,
    isToets: (d, slotId) => entries[`${d}|${slotId}`]?.color === 'yellow',
  })
  const hwCards = hw.kaarten
  const gevondenLeerlingen = students.filter(s => !stuSearch || s.name.toLowerCase().includes(stuSearch.toLowerCase()))
  // Bladeren met de pijlen naast het leerlingvak: alfabetisch, voor begeleiders
  const gesorteerdeLeerlingen = [...students].sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }))
  const stuIndex     = gesorteerdeLeerlingen.findIndex(s => s.id === studentId)
  const kanBladeren  = userRole?.role !== 'leerling' && gesorteerdeLeerlingen.length > 1
  const bladerLeerling = (stap) => {
    const volgende = gesorteerdeLeerlingen[stuIndex + stap]
    if (volgende) setStudentId(volgende.id)
  }
  // Weekplanning, standaardrooster en PWS: beheerder, coördinator en coach.
  // Niet in een afgesloten schooljaar (archief).
  const editable     = heeftRecht('planner_bewerken') && !alleenBekijken

  // Bereken actieve periode op basis van weekStart + periodetype van leerling
  const currentPeriod = (() => {
    if (!selectedStu || !schoolPeriods.length) return null
    const pt   = selectedStu.period_type_id ?? null // null = Regulier
    const wStr = formatDate(weekStart)
    const relevant = schoolPeriods.filter(p => (p.period_type_id ?? null) === pt)
    return relevant.find(p => {
      if (!p.date_from && !p.date_to) return false
      const from = p.date_from ?? '0000-00-00'
      const to   = p.date_to   ?? '9999-12-31'
      return wStr >= from && wStr <= to
    }) ?? null
  })()
  // Standaard alleen Uur 1 t/m 10; de ochtendknop toont 0:00–8:25 (ook 8:00–8:25)
  const visibleSlots = [
    ...(showMorning ? MORNING_SLOTS : []),
    ...SCHOOL_SLOTS,
    ...(showEvening ? EVENING_SLOTS : []),
  ]
  // Een toets staat in elk uur dat hij raakt, maar de tekst (tijd, vak, onderwerp)
  // tonen we één keer: in het uur waarin het grootste deel van de toets valt.
  const toetsLabelUur = (ds, entry) => {
    let beste = null, meeste = 0
    for (const s of visibleSlots) {
      const e = entries[`${ds}|${s.id}`]
      if (s.kind === 'pause' || e?.color !== 'yellow' || e.note !== entry.note || e.toets_begin !== entry.toets_begin) continue
      const d = toetsDeel(e, s), t = slotTijden(s)
      const minuten = (d ? d.tot - d.van : 1) * (t.tot - t.van)
      if (minuten > meeste) { beste = s.id; meeste = minuten }
    }
    return beste
  }

  // ── Toetskaarten: buiten de bewerkstand één kaart over alle uren van een toets ──
  // De uren zelf krijgen dan de status die ze zonder toets hebben (onder_kleur).
  const rasterRef = useRef(null)
  const [toetsKaarten, setToetsKaarten] = useState([])
  const toetsBlokken = useMemo(() => {
    if (editMode) return []
    const blokken = []
    weekDates.forEach((date) => {
      const ds = formatDate(date)
      let huidig = null
      for (const s of visibleSlots) {
        if (s.kind === 'pause') continue      // een toets loopt door over de pauze
        const e = entries[`${ds}|${s.id}`]
        const sleutel = e?.color === 'yellow' ? `${e.note ?? ''}|${e.toets_begin ?? ''}|${e.toets_minuten ?? ''}` : null
        if (sleutel && huidig?.sleutel === sleutel) { huidig.laatste = s; continue }
        huidig = sleutel ? { sleutel, ds, eerste: s, laatste: s, entry: e } : null
        if (huidig) blokken.push(huidig)
      }
    })
    return blokken
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, weekDates.map(formatDate).join(), visibleSlots.length, showMorning, showEvening, editMode])

  useLayoutEffect(() => {
    const raster = rasterRef.current
    if (!raster) return
    const meet = () => {
      const r0 = raster.getBoundingClientRect()
      const cel = (ds, slot) => raster.querySelector(`td[data-cel="${ds}|${slot.id}"]`)?.getBoundingClientRect()
      setToetsKaarten(toetsBlokken.map(b => {
        const a = cel(b.ds, b.eerste), z = cel(b.ds, b.laatste)
        if (!a || !z) return null
        const van = toetsDeel(b.entry, b.eerste)?.van ?? 0
        const tot = toetsDeel(b.entry, b.laatste)?.tot ?? 1
        const top = a.top - r0.top + van * a.height
        return { ...b, left: a.left - r0.left, width: a.width, top, height: Math.max(18, z.top - r0.top + tot * z.height - top) }
      }).filter(Boolean))
    }
    meet()
    const ro = new ResizeObserver(meet)
    ro.observe(raster)
    return () => ro.disconnect()
  }, [toetsBlokken])

  // Huiswerkkaarten die de leerling in de Huiswerkplanner heeft ingepland, per "datum|uur"
  const hwByCell = {}
  hwCards.forEach(c => {
    if (c.date && c.slot_id) {
      const key = `${c.date}|${c.slot_id}`
      ;(hwByCell[key] ??= []).push(c)
    }
  })
  const weekRangeLabel = `${weekStart.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} – ${addDays(weekStart, 4).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`
  const weeksRangeLabel = `${weekStart.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} – ${addDays(weekStart, 5 * 7 + 4).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`

  const toggleMode = mode => setViewMode(v => v === mode ? 'week' : mode)

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={S.page}>

      {/* ══ 1. Schoolbalk ══════════════════════════════════════════════════ */}
      <AppBar product="plan_it" backTo="/" />

      {/* ══ 2. Leerlingenbalk ══════════════════════════════════════════════ */}
      <div style={S.studentBar}>
        <div style={S.studentBarInner}>

          {/* Leerling kiezen (popup met alfabetische lijst): alleen het icoon, vóór de naam */}
          {userRole?.role !== 'leerling' && (
            <button type="button" style={S.leerlingBtn} onClick={() => { setStuSearch(''); setShowStuList(true) }}
              title="Leerling kiezen" aria-label="Leerling kiezen">
              <Icoon naam="leerling" kleur="#2D82B5" size={20} />
            </button>
          )}

          {/* Naam + meta-chips van geselecteerde leerling */}
          {selectedStu && (
            <div style={S.stuNav}>
            {/* Vorige leerling (alfabetisch) — niet voor een leerling zelf */}
            {kanBladeren && (
              <button type="button" onClick={() => bladerLeerling(-1)} disabled={stuIndex <= 0}
                title={stuIndex > 0 ? `Vorige: ${gesorteerdeLeerlingen[stuIndex - 1].name}` : 'Eerste leerling'}
                aria-label="Vorige leerling"
                style={{ ...S.weekArrowBtn, ...(stuIndex <= 0 ? S.stuNavUit : {}) }}>←</button>
            )}
            <div style={S.studentMeta}>
              <div style={S.stuMetaLinks}>
              {/* Rij 1: naam + klas · onderwijssoort · leerjaar in één balkje */}
              <div style={S.stuMetaRow1}>
                <span style={S.stuNameChip}>{selectedStu.name}</span>
                {klasBalk(selectedStu) && <span style={S.metaChipSmall}>{klasBalk(selectedStu)}</span>}
              </div>
              {/* Rij 2: huidige periode + vakken + PWS bolletjes */}
              <div style={S.stuMetaRow2}>
                {currentPeriod && <span style={S.periodChip}>{currentPeriod.name}</span>}
                {/* De vakken van de huidige periode; zonder aparte lijst alle vakken van de leerling */}
                {((currentPeriod && selectedStu.vakken_per_periode?.[currentPeriod.id]) || selectedStu.vakken || []).map(v => (
                  <span key={v} style={S.vakChip}>{v}</span>
                ))}
                {/* PWS bolletjes — alleen voor leerlingen die een PWS doen, klikbaar in edit-modus */}
                {selectedStu.pws_active !== false && (
                <div style={S.pwsDotsWrap}>
                  <span style={S.pwsLabel}>PWS</span>
                  {Array.from({ length: 5 }).map((_, idx) => {
                    const pwsStr  = normalizePwsStr(selectedStu.pws_status)
                    const char    = pwsStr[idx] ?? 'r'
                    const dotColor = PWS_DOT_COLORS[char] ?? '#DC3545'
                    const hovered = hoveredPwsDot === idx
                    return (
                      <div key={idx} style={{ position: 'relative' }}
                        onMouseEnter={() => setHoveredPwsDot(idx)}
                        onMouseLeave={() => setHoveredPwsDot(null)}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (!editMode) return
                            handlePwsUpdate(cycleDot(selectedStu.pws_status, idx))
                          }}
                          style={{
                            ...S.pwsDot,
                            backgroundColor: dotColor,
                            cursor: editMode ? 'pointer' : 'default',
                            transform: hovered && editMode ? 'scale(1.35)' : 'scale(1)',
                            outline: 'none', border: 'none',
                          }}
                        />
                        {hovered && (
                          <div style={S.pwsTooltip}>
                            {PWS_DOT_LABELS[idx]}
                            <div style={S.pwsTooltipArrow} />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                )}
              </div>
              </div>

              {/* Rechts: sport bovenaan, rooster en potlood eronder */}
              <div style={S.stuMetaRechts}>
                {selectedStu.sport ? <span style={S.sportChip}>{selectedStu.sport}</span> : <span />}
                {/* Rooster + potlood knoppen — beheerder, coördinator en coach */}
                {editable && (
                  <div style={S.stuMetaActions}>
                    <button
                      onClick={() => setShowRooster(true)}
                      title="Standaard rooster instellen"
                      style={S.roosterBtn}
                    >
                      <Icoon naam="rooster" kleur="#2D82B5" />
                    </button>
                    <button
                      onClick={() => setEditMode(v => !v)}
                      title={editMode ? 'Bewerken stoppen' : 'Rooster bewerken'}
                      style={{ ...S.editBtn, ...(editMode ? S.editBtnOn : {}) }}
                    >
                      <Icoon naam="potlood" kleur="#2D82B5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
            {/* Volgende leerling (alfabetisch) */}
            {kanBladeren && (
              <button type="button" onClick={() => bladerLeerling(1)} disabled={stuIndex >= gesorteerdeLeerlingen.length - 1}
                title={stuIndex < gesorteerdeLeerlingen.length - 1 ? `Volgende: ${gesorteerdeLeerlingen[stuIndex + 1].name}` : 'Laatste leerling'}
                aria-label="Volgende leerling"
                style={{ ...S.weekArrowBtn, ...(stuIndex >= gesorteerdeLeerlingen.length - 1 ? S.stuNavUit : {}) }}>→</button>
            )}
            </div>
          )}

        </div>
      </div>

      {/* ══ 3. Week-/maandkiezer ═══════════════════════════════════════════ */}
      <div style={S.weekBar}>
        {/* Links iets breder: de weekzoeker staat op ongeveer 60% van het scherm */}
        <div style={{ ...S.weekBarSide, flex: 1.5 }} />
        <div style={S.weekMidden}>
        <div style={S.weekPill}>
          <button
            onClick={() => {
              if (viewMode === 'month') setMonthDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1))
              else if (viewMode === 'weeks') setWeekStart(d => addDays(d, -42))
              else setWeekStart(d => addDays(d, -7))
            }}
            title="Vorige"
            style={S.weekPijl}
          >
            ←
          </button>
          <div style={S.weekCenter}>
            {viewMode === 'week' && (
              <>
                <div style={S.weekNumBadge}>Week {weekNum}</div>
                <div style={S.weekRange}>{weekRangeLabel}</div>
              </>
            )}
            {viewMode === 'month' && (
              <div style={S.weekNumBadge}>
                {monthDate.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })}
              </div>
            )}
            {viewMode === 'weeks' && (
              <>
                <div style={S.weekNumBadge}>Week {weekNum} – {weekNum + 5}</div>
                <div style={S.weekRange}>{weeksRangeLabel}</div>
              </>
            )}
          </div>
          <button
            onClick={() => {
              if (viewMode === 'month') setMonthDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1))
              else if (viewMode === 'weeks') setWeekStart(d => addDays(d, 42))
              else setWeekStart(d => addDays(d, 7))
            }}
            title="Volgende"
            style={S.weekPijl}
          >
            →
          </button>
        </div>
          {/* Vandaag / Maand / Week: klein, gecentreerd onder de weekzoeker */}
          <div style={S.weekSideBtns}>
            <button
              onClick={() => {
                if (viewMode === 'month') { const n = new Date(); setMonthDate(new Date(n.getFullYear(), n.getMonth(), 1)) }
                else setWeekStart(getMonday(new Date()))
              }}
              style={S.todayBtn}
            >
              Vandaag
            </button>
            <button
              onClick={() => toggleMode('month')}
              style={{ ...S.todayBtn, ...(viewMode === 'month' ? {} : S.maandBtnInactive) }}
            >
              Maand
            </button>
            <button
              onClick={() => toggleMode('weeks')}
              style={{ ...S.todayBtn, ...(viewMode === 'weeks' ? {} : S.maandBtnInactive) }}
            >
              Week
            </button>
          </div>
        </div>
        <div style={S.weekBarSide} />
      </div>


      {/* ══ 4a. Maandgrid ══════════════════════════════════════════════════ */}
      {viewMode === 'month' && (
        <MonthGrid
          monthDate={monthDate}
          monthEntries={monthEntries}
          todayStr={todayStr}
        />
      )}

      {/* ══ 4c. 6-wekenoverzicht ═════════════════════════════════════════════ */}
      {viewMode === 'weeks' && (
        <WeeksOverview
          weekStart={weekStart}
          weeksEntries={weeksEntries}
          studentRooster={studentRooster}
          todayStr={todayStr}
        />
      )}

      {/* ══ 4b. Roostergrid (weekweergave) ═════════════════════════════════ */}
      {/* display moet 'flex' blijven (zie S.gridOuter): alleen dan krimpt het rooster
          mee en scrolt het intern, zodat ook Uur 9 en 10 bereikbaar zijn */}
      <div style={{ ...S.gridOuter, display: viewMode === 'week' ? 'flex' : 'none' }}>
        {loading && <div style={S.loadingOverlay}>Laden…</div>}

        {/* Met alleen de lesuren krimpt de doos tot na Uur 10 (geen lege
            ruimte eronder); zodra ochtend/avond aan staan en de tabel hoger
            wordt dan het scherm, vult de doos de ruimte en scrollt intern
            zodat echt alle uren bereikbaar blijven. */}
        <div style={{ ...S.gridRij, ...(showMorning || showEvening ? { flex: 1 } : {}) }}>
        {/* Links: het huiswerk dat nog geen uur heeft, per vak onder elkaar */}
        {isEnabled('huiswerk') && selectedStu && (userRole?.role === 'leerling' || heeftRecht('huiswerk_bekijken') || heeftRecht('planner_bekijken')) && (
          <HuiswerkBalk hw={hw} magPlannen={magPlannenHw} leerling={selectedStu} kolom />
        )}
        <div style={{ ...(showMorning || showEvening ? S.gridFrameTall : S.gridFrame), flex: 1, minWidth: 0 }}>
        <div style={showMorning || showEvening ? S.gridScrollTall : S.gridScroll}>
          <div ref={rasterRef} style={{ position: 'relative' }}>
          <table style={S.table}>
            <thead>
              <tr>
                {/* ── Hoekcel: ☀️ / 🌙 knoppen ── */}
                <th style={S.cornerCell}>
                  <div style={S.cornerBtns}>
                    <button
                      onClick={() => setShowMorning(v => !v)}
                      title="Ochtend tonen/verbergen (0:00–8:25)"
                      style={{ ...S.cornerBtn, ...(showMorning ? S.cornerBtnOn : {}) }}
                    ><Icoon naam="ochtend" kleur="#2D82B5" /></button>
                    <button
                      onClick={() => setShowEvening(v => !v)}
                      title="Avondslots tonen/verbergen"
                      style={{ ...S.cornerBtn, ...(showEvening ? S.cornerBtnOn : {}) }}
                    ><Icoon naam="avond" kleur="#2D82B5" /></button>
                    <button
                      onClick={() => setShowWeekend(v => !v)}
                      title="Weekend tonen/verbergen"
                      style={{ ...S.cornerBtn, ...(showWeekend ? S.cornerBtnOn : {}) }}
                    ><Icoon naam="weekend" kleur="#2D82B5" /></button>
                  </div>
                </th>

                {/* Dag-headers */}
                {weekDates.map((date, i) => {
                  const ds        = formatDate(date)
                  const isToday   = ds === todayStr
                  const isWeekend = i >= 5
                  return (
                    <th key={i} style={{
                      ...S.dayHeader,
                      ...(isToday   ? S.dayHeaderToday    : {}),
                      ...(isWeekend ? S.dayHeaderWeekend  : {}),
                    }}>
                      <div style={S.dagKopVak}>
                        <div style={{ ...S.dayName, ...(isToday ? S.dayNameToday : {}) }}>
                          {allDays[i]?.fullLabel ?? ''}
                        </div>
                        <div style={{ ...S.dayDate, ...(isToday ? S.dayDateToday : {}) }}>
                          {date.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}
                        </div>
                        {isToday && <div style={S.todayLine} />}
                        {/* Toetsweek uit de jaarplanner: rood label op elke dag van de toetsweek */}
                        {toetsweekOp(formatDate(date)) && (
                          <span style={S.toetsweek} title={toetsweekOp(formatDate(date)).name}>{toetsweekOp(formatDate(date)).name}</span>
                        )}
                        {/* Ziekmelding (hele dag) */}
                        {ziekOp(ds) && (
                          <span style={{ ...S.toetsweek, background: '#FDECEC', color: '#B42318', borderColor: '#F5C2C0' }}
                            title={`Ziek gemeld${ziekOp(ds).gemeld_door_naam ? ` door ${ziekOp(ds).gemeld_door_naam}` : ''}${ziekOp(ds).toelichting ? ` — ${ziekOp(ds).toelichting}` : ''}`}>
                            Ziek
                          </span>
                        )}
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>

            <tbody>
              {visibleSlots.map(slot => {
                const isPause = slot.kind === 'pause'
                const isExtra = slot.kind === 'extra'
                const rowH    = isPause ? 20 : isExtra ? 27 : 36   // 10% lager dan eerst

                return (
                  <tr key={slot.id}>
                    {/* Rijlabel */}
                    <td style={{
                      ...S.rowLabel,
                      height: rowH,
                      ...(isPause ? S.rowLabelPause : isExtra ? S.rowLabelExtra : {}),
                    }}>
                      {/* Inner div voor flex-layout — NIET op de td zelf, want display:flex
                          op een <td> overschrijft het table-layout algoritme in sommige
                          browsers, waardoor de cel breder wordt dan de kolom. */}
                      <div style={S.rowLabelInner}>
                        {/* Ochtend- en avonduren: alleen de tijd, geen "Vroeg 1" / "Avond 1" */}
                        {isExtra
                          ? <span style={S.slotName}>{slot.time}</span>
                          : <>
                              <span style={S.slotName}>{slot.label}</span>
                              <span style={S.slotTime}>{slot.time}</span>
                            </>}
                      </div>
                    </td>

                    {/* Cellen */}
                    {weekDates.map((date, di) => {
                      const ds        = formatDate(date)
                      const key       = `${ds}|${slot.id}`
                      const entry     = entries[key]
                      const color     = entry?.color
                      const cdef      = color ? COLORS[color] : null
                      // Een toets die maar een deel van het uur duurt: dat deel geel, de
                      // rest in de status die het uur zonder toets heeft
                      const deel      = toetsDeel(entry, slot)
                      const onder     = deel ? COLORS[entry.onder_kleur] ?? null : null
                      const pct       = (f) => `${Math.round(f * 1000) / 10}%`
                      const verloop   = (toets, rest) => deel && `linear-gradient(to bottom, ${rest} ${pct(deel.van)}, ${toets} ${pct(deel.van)}, ${toets} ${pct(deel.tot)}, ${rest} ${pct(deel.tot)})`
                      const toetsTekst = color !== 'yellow' || toetsLabelUur(ds, entry) === slot.id
                      // Buiten de bewerkstand staat een toets als kaart over de uren; het uur zelf
                      // toont dan de status die het zonder toets heeft
                      const kaart     = color === 'yellow' && !editMode && !isPause
                      const zicht     = kaart ? (COLORS[entry.onder_kleur] ?? null) : cdef
                      const isToday   = ds === todayStr
                      const isWeekend = di >= 5
                      const isSav     = saving === key

                      return (
                        <td
                          key={di}
                          {...(magPlannenHw && !editMode && !isPause ? {
                            onDragOver: e => { if (hw.kanHier(ds, slot.id)) { e.preventDefault(); setHwSleepOver(key) } },
                            onDragLeave: () => setHwSleepOver(k => k === key ? null : k),
                            onDrop: e => { e.preventDefault(); setHwSleepOver(null); hw.neerzetten(e.dataTransfer.getData('text/plain'), ds, slot.id) },
                          } : {})}
                          data-cel={key}
                          style={{
                            ...S.cell,
                            ...(hwSleepOver === key ? { outline: '2px dashed #2D82B5', outlineOffset: -2 } : {}),
                            height: rowH,
                            ...(isPause   ? S.cellPause   : {}),
                            ...(isExtra   ? S.cellExtra   : {}),
                            ...(isToday   ? S.cellToday   : {}),
                            ...(isWeekend && !zicht ? S.cellWeekend : {}),
                            ...(zicht ? { backgroundColor: zicht.bg } : {}),
                            ...(!zicht && !isPause && ziekOp(ds) ? { backgroundImage: 'repeating-linear-gradient(135deg, transparent 0 6px, rgba(180,35,24,.06) 6px 12px)' } : {}),
                            ...(deel && !kaart ? { backgroundColor: onder?.bg ?? '#fff', backgroundImage: verloop(cdef.bg, onder?.bg ?? '#fff') } : {}),
                          }}
                        >
                          {/* Inner wrapper — position:relative hier, NIET op de td zelf,
                              zodat de td geen eigen stacking context aanmaakt en de
                              sticky rijlabel (zIndex:2) er altijd bovenop blijft. */}
                          {/* De tekst van een toets valt binnen het gele deel van het uur */}
                          <div style={{ ...S.cellInner, ...(deel && toetsTekst && !editMode && !kaart ? { boxSizing: 'border-box', paddingTop: deel.van * rowH, paddingBottom: (1 - deel.tot) * rowH } : {}) }}>
                            {/* Kleur-stripe links */}
                            {zicht && <div style={{ ...S.colorStripe, backgroundColor: zicht.border, ...(deel && !kaart ? { backgroundColor: 'transparent', backgroundImage: verloop(cdef.border, onder?.border ?? 'transparent') } : {}) }} />}

                            {/* Status badge of volledig label (Toets) */}
                            {kaart ? (zicht && !isExtra && (
                              <div style={{ ...S.statusBadge, backgroundColor: zicht.border }}>{STATUS_ABBR[entry.onder_kleur] ?? '?'}</div>
                            )) : cdef && !isPause && !editMode && !isExtra && (
                              color === 'yellow'
                                ? toetsTekst && <span style={{ ...S.colorText, color: cdef.text }}>{COLORS[color].label}</span>
                                : <div style={{ ...S.statusBadge, backgroundColor: cdef.border }}>
                                    {STATUS_ABBR[color] ?? '?'}
                                  </div>
                            )}

                            {/* Lesrooster label */}
                            {!isPause && !editMode && (() => {
                              const r = studentRooster[`${di}|${slot.id}`]
                              if (r?.vak) return <span style={S.lesLabel}>les {r.vak}</span>
                              // Les uit Zermelo (als er geen vast lesrooster is)
                              const z = zermelo[`${ds}|${slot.id}`]?.[0]
                              return z ? (
                                <span style={{ ...S.lesLabel, ...(z.vervallen ? { textDecoration: 'line-through', opacity: 0.6 } : {}) }}
                                  title={`${z.vak} · ${z.docent}${z.lokaal ? ` · lokaal ${z.lokaal}` : ''}${z.vervallen ? ' · vervallen' : ''} (Zermelo)`}>
                                  les {z.vak}
                                </span>
                              ) : null
                            })()}

                            {/* Kleur-rondjes in edit-mode */}
                            {editMode && !isPause && (
                              <div style={{ ...S.dotRow, ...(isExtra ? S.dotRowExtra : {}) }}>
                                {/* Toets (geel) staat niet tussen de bolletjes: die plan je via het toetsicoon */}
                                {COLOR_ORDER.filter(c => c !== 'yellow').map(c => {
                                  const isActive = color === c
                                  return (
                                    <button
                                      key={c}
                                      title={COLORS[c].label}
                                      onClick={() => handleColorSelect(ds, slot.id, c)}
                                      style={{
                                        ...S.dot,
                                        backgroundColor: COLORS[c].border,
                                        outline: isActive ? `2px solid ${COLORS[c].border}` : 'none',
                                        outlineOffset: 2,
                                        opacity: isActive ? 1 : 0.55,
                                        transform: isActive ? 'scale(1.2)' : 'scale(1)',
                                      }}
                                    />
                                  )
                                })}
                                <button
                                  type="button"
                                  onClick={() => setToetsVoor({ date: ds, slot })}
                                  title={color === 'yellow' ? 'Toets wijzigen' : 'Toets inplannen'}
                                  aria-label={color === 'yellow' ? 'Toets wijzigen' : 'Toets inplannen'}
                                  style={{ ...S.toetsBtn, ...(color === 'yellow' ? S.toetsBtnAan : {}) }}
                                ><Icoon naam="toets" kleur="#2D82B5" /></button>
                                {/* Opmerking bij dit uur: opslaan bij verlaten van het veld of Enter */}
                                <input
                                  key={`${key}|${entry?.note ?? ''}`}
                                  defaultValue={entry?.note ?? ''}
                                  placeholder="opmerking"
                                  maxLength={200}
                                  onBlur={e => handleNoteSave(ds, slot.id, e.target.value)}
                                  onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                                  style={S.noteInput}
                                  aria-label={`Opmerking ${slot.label}`}
                                />
                              </div>
                            )}

                            {/* Opmerking (buiten de bewerkstand); volledig bij aanwijzen */}
                            {!editMode && !isPause && entry?.note && toetsTekst && !kaart && (
                              <span style={S.noteLabel} title={[toetsTijdTekst(entry), entry.note].filter(Boolean).join(' · ')}>
                                {color === 'yellow' && toetsTijdTekst(entry) ? `${toetsTijdTekst(entry)} · ` : ''}{entry.note}
                              </span>
                            )}

                            {/* Opslaan indicator */}
                            {isSav && <div style={S.savingPulse} />}

                            {/* Docenten die in dit uur les geven aan de klas van deze leerling
                                (uit Zermelo). Details bij aanwijzen. */}
                            {!isPause && !isExtra && !editMode && di < 5 && zermelo[`${ds}|${slot.id}`] && (
                              <div style={S.docentDots}>
                                {zermelo[`${ds}|${slot.id}`].map((r, i) => (
                                  <span
                                    key={i}
                                    title={`${r.vak} · ${r.docent} geeft les${r.klassen ? ` aan ${r.klassen}` : ''}${r.lokaal ? ` · lokaal ${r.lokaal}` : ''}${r.vervallen ? ' · vervallen' : ''}`}
                                    style={{ ...S.docentDotLes, ...(r.vervallen ? { opacity: 0.35 } : {}) }}
                                  />
                                ))}
                              </div>
                            )}

                            {/* Huiswerk in dit uur — rechts, max 2, onder elkaar. De leerling
                                sleept een kaartje naar een ander uur of zet het terug in de balk (×). */}
                            {!isPause && hwByCell[`${ds}|${slot.id}`]?.length > 0 && (
                              <div style={S.hwBadgeCol}>
                                {hwByCell[`${ds}|${slot.id}`].map(card => (
                                  <div key={card.id} title={card.opmerking || card.vak}
                                    draggable={magPlannenHw && !editMode}
                                    onDragStart={e => e.dataTransfer.setData('text/plain', card.id)}
                                    style={{ ...S.hwBadge, color: vakKleur(card.vak).tekst, backgroundColor: vakKleur(card.vak).bg, borderColor: vakKleur(card.vak).rand, ...(magPlannenHw && !editMode ? { cursor: 'grab' } : {}) }}>
                                    HW {card.vak}
                                    {magPlannenHw && !editMode && (
                                      <button type="button" style={{ ...S.hwTerug, color: vakKleur(card.vak).tekst }} onClick={() => hw.terug(card.id)}
                                        title="Terug naar de huiswerkbalk" aria-label={`Huiswerk ${card.vak} terugzetten`}>×</button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
          {/* Toetskaarten over de uren heen (buiten de bewerkstand) */}
          {toetsKaarten.map(k => {
            const info = leesToetsNotitie(k.entry.note)
            const tijd = toetsTijdTekst(k.entry) ?? `${k.eerste.time.split('–')[0]}–${k.laatste.time.split('–')[1] ?? ''}`
            const ruim = k.height >= 52
            return (
              <div key={`${k.ds}|${k.eerste.id}`} style={{ ...S.toetsKaart, left: k.left + 2, width: Math.max(0, k.width - 4), top: k.top + 1, height: Math.max(0, k.height - 2) }}
                title={[`Toets ${tijd}`, info ? `${info.vak}${info.onderwerp ? ` – ${info.onderwerp}` : ''}` : k.entry.note, info?.pta ? 'PTA' : null].filter(Boolean).join(' · ')}>
                <div style={S.toetsKaartKop}>
                  <span style={S.toetsKaartLabel}>Toets</span>
                  <span style={S.toetsKaartTijd}>{tijd}</span>
                  {info?.pta && <span style={S.toetsKaartPta}>PTA</span>}
                </div>
                <div style={{ ...S.toetsKaartVak, ...(ruim ? {} : { whiteSpace: 'nowrap' }) }}>
                  {info ? <><b>{info.vak}</b>{info.onderwerp ? ` – ${info.onderwerp}` : ''}</> : (k.entry.note ?? '')}
                </div>
              </div>
            )
          })}
          </div>
        </div>
        </div>
        {/* Rechts van het rooster: statuskleuren onder elkaar (naam bij aanwijzen) en de knoppen */}
        <div style={S.statusKolom} aria-label="Statuskleuren">
          {COLOR_ORDER.map(c => (
            <div key={c} style={S.statusPlek}
              onMouseEnter={() => setStatusHover(c)} onMouseLeave={() => setStatusHover(null)}>
              <span style={{ ...S.statusBol, backgroundColor: COLORS[c].border }} aria-label={COLORS[c].label}>
                {STATUS_LETTER[c] ?? COLORS[c].label[0]}
              </span>
              {statusHover === c && (
                <span style={{ ...S.statusNaam, color: COLORS[c].text, backgroundColor: COLORS[c].bg, borderColor: COLORS[c].border }}>
                  {COLORS[c].label}
                </span>
              )}
            </div>
          ))}
          {/* Onder de statuskleuren: lesplanners, verlof en printen */}
          <div style={S.icoonKnoppen}>
              {magVerlofAanvragen && (
                <button type="button" onClick={() => setShowVerlof(true)} style={S.icoonBtn}
                  title="Verlof aanvragen" aria-label="Verlof aanvragen"><Icoon naam="hand" kleur="#2D82B5" /></button>
              )}
              {magVerlofInvoeren && selectedStu && !alleenBekijken && (
                <button type="button" onClick={() => setToonVerlofNamens(true)} style={S.icoonBtn}
                  title={`Verlof invoeren voor ${selectedStu.name}`} aria-label="Verlof invoeren"><Icoon naam="hand" kleur="#2D82B5" /></button>
              )}
              {magZiekMelden && selectedStu && !alleenBekijken && (
                <button type="button" onClick={() => setToonZiek(true)} style={S.icoonBtn}
                  title={`${selectedStu.name} ziek melden`} aria-label="Ziek melden"><Icoon naam="afmelding" kleur="#2D82B5" /></button>
              )}
              {/* Weekplanning printen (kies welke leerlingen) */}
              {viewMode === 'week' && students.length > 0 && (
                <button type="button" onClick={() => setShowPrint(true)} style={S.icoonBtn}
                  title="Weekplanning printen" aria-label="Weekplanning printen"><Icoon naam="print" kleur="#2D82B5" /></button>
              )}
              {/* Toets plannen voor deze leerling (zelfde formulier als op de pagina Toetsen) */}
              {editable && selectedStu && (
                <button type="button" onClick={() => setToonToetsPlannen(true)} style={S.icoonBtn}
                  title={`Toets plannen voor ${selectedStu.name}`} aria-label="Toets plannen"><Icoon naam="toets" kleur="#2D82B5" /></button>
              )}
          </div>
        </div>
        </div>
      </div>


      {/* ══ Weekplanning printen ════════════════════════════════════════════ */}
      {showPrint && (
        <PrintWeekplanning
          leerlingen={gesorteerdeLeerlingen}
          weekStart={weekStart}
          onClose={() => setShowPrint(false)}
        />
      )}

      {/* ══ Toets plannen met koppelen en uitnodiging ══════════════════════ */}
      {toonToetsPlannen && selectedStu && (
        <ToetsPlannen
          leerlingen={students}
          beginLeerling={selectedStu.id}
          onKlaar={() => setVerlofTik(t => t + 1)}
          onClose={() => setToonToetsPlannen(false)}
        />
      )}

      {/* ══ Toets inplannen (bewerkstand) ══════════════════════════════════ */}
      {toetsVoor && selectedStu && (
        <ToetsModal
          leerling={selectedStu}
          schoolId={effectiveSchoolId}
          datum={toetsVoor.date}
          slot={toetsVoor.slot}
          onGewijzigd={() => setVerlofTik(t => t + 1)}
          onClose={() => setToetsVoor(null)}
        />
      )}

      {toonVerlofNamens && selectedStu && (
        <VerlofAanvraagModal leerling={selectedStu} schoolId={effectiveSchoolId} namens
          onClose={() => { setToonVerlofNamens(false); setVerlofTik(t => t + 1) }} />
      )}

      {/* ══ Ziek melden ══════════════════════════════════════════════════ */}
      {toonZiek && selectedStu && (
        <ZiekModal leerlingen={[selectedStu]} meldingen={ziek} leerlingId={selectedStu.id}
          onClose={() => setToonZiek(false)} onKlaar={() => { setToonZiek(false); setVerlofTik(t => t + 1) }} />
      )}

      {/* ══ Verlof aanvragen (leerling) ════════════════════════════════════ */}
      {showVerlof && (
        <VerlofAanvraagModal
          leerling={{ id: userRole.student_id }}
          schoolId={effectiveSchoolId}
          onClose={() => setShowVerlof(false)}
        />
      )}

      {/* ══ 6. Leerlingenlijst popup ═══════════════════════════════════════ */}
      {showStuList && (
        <div style={S.modalOverlay} onClick={() => setShowStuList(false)}>
          <div style={{ ...S.modal, maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <div style={S.modalTitle}><Icoon naam="leerling" kleur="#2D82B5" /> Alle leerlingen</div>
              <button style={S.modalClose} onClick={() => setShowStuList(false)}><Icoon naam="sluit" /></button>
            </div>
            {/* Zoeken op naam binnen de lijst */}
            <div style={{ padding: '10px 16px 4px' }}>
              <div style={S.stuSearchWrap}>
                <span style={S.stuSearchIcon}><Icoon naam="zoek" /></span>
                <input
                  style={S.stuSearchInput}
                  placeholder="Zoek leerling…"
                  value={stuSearch}
                  onChange={e => setStuSearch(e.target.value)}
                  aria-label="Zoek leerling"
                  autoFocus
                />
              </div>
            </div>
            <div style={{ maxHeight: 480, overflowY: 'auto', padding: '8px 0' }}>
              {gevondenLeerlingen.map(s => (
                <div
                  key={s.id}
                  onClick={() => { setStudentId(s.id); setShowStuList(false) }}
                  style={{
                    ...S.stuListItem,
                    background: s.id === studentId ? '#E5EFF6' : 'transparent',
                    borderLeft: s.id === studentId ? '3px solid #2D82B5' : '3px solid transparent',
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 15 }}>{s.name}</span>
                  {klasTekst(s) && <span style={{ color: '#999', fontSize: 12, marginLeft: 8 }}>{klasTekst(s)}</span>}
                  {s.sport && <span style={{ color: '#bbb', fontSize: 12, marginLeft: 4 }}>· {s.sport}</span>}
                </div>
              ))}
              {gevondenLeerlingen.length === 0 && (
                <div style={{ padding: '20px 20px', color: '#aaa', fontSize: 13 }}>Geen leerlingen gevonden.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══ 7. Standaard rooster popup ═════════════════════════════════════ */}
      {showRooster && editable && (
        <div style={S.modalOverlay} onClick={() => !savingDefault && setShowRooster(false)}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>

            {/* Header */}
            <div style={S.modalHeader}>
              <div>
                <div style={S.modalTitle}><Icoon naam="rooster" kleur="#2D82B5" /> Standaard rooster</div>
                <div style={S.modalSub}>
                  Stel het rooster in dat geldt voor heel het schooljaar.
                  Wijzigingen gaan in per vandaag.
                </div>
              </div>
              <button style={S.modalClose} onClick={() => setShowRooster(false)} disabled={savingDefault}><Icoon naam="sluit" /></button>
            </div>

            {/* Grid */}
            <div style={S.modalBody}>
              <table style={S.defTable}>
                <thead>
                  <tr>
                    <th style={S.defCorner} />
                    {['Ma','Di','Wo','Do','Vr'].map(d => (
                      <th key={d} style={S.defDayHead}>{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {SCHOOL_SLOTS.map(slot => {
                    const isPause = slot.kind === 'pause'
                    return (
                      <tr key={slot.id}>
                        <td style={{ ...S.defRowLabel, ...(isPause ? S.defRowLabelPause : {}) }}>
                          <div style={{ ...S.rowLabelInner, height: 36 }}>
                            <span style={S.slotName}>{slot.label}</span>
                            {!isPause && <span style={S.slotTime}>{slot.time}</span>}
                          </div>
                        </td>
                        {[0,1,2,3,4].map(dayIdx => {
                          const key   = `${dayIdx}|${slot.id}`
                          const color = defaultEntries[key]
                          const cdef  = color ? COLORS[color] : null
                          return (
                            <td
                              key={dayIdx}
                              onClick={() => !isPause && handleDefaultSelect(dayIdx, slot.id)}
                              style={{
                                ...S.defCell,
                                ...(isPause ? S.defCellPause : {}),
                                ...(cdef ? { backgroundColor: cdef.bg } : {}),
                                cursor: isPause ? 'default' : 'pointer',
                              }}
                            >
                              {cdef && !isPause && (
                                <div style={S.defCellContent}>
                                  <div style={{ ...S.defDot, backgroundColor: cdef.border }} />
                                  <span style={{ fontSize: 10, fontWeight: 700, color: cdef.text }}>
                                    {cdef.label}
                                  </span>
                                </div>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div style={S.modalFooter}>
              <div style={S.modalLegend}>
                {['green','red','blue'].map(c => (
                  <div key={c} style={S.modalLegendItem}>
                    <div style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: COLORS[c].border, flexShrink: 0 }} />
                    <span>{COLORS[c].label}</span>
                  </div>
                ))}
                <span style={{ color: '#AAA', fontSize: 11 }}>· klik cel om kleur te wisselen</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={S.cancelBtn} onClick={() => setShowRooster(false)} disabled={savingDefault}>
                  Annuleren
                </button>
                <button style={S.saveBigBtn} onClick={saveDefaultSchedule} disabled={savingDefault}>
                  {savingDefault ? 'Opslaan…' : 'Opslaan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── MonthGrid component ────────────────────────────────────────────────────────
const MAAND_UREN = SCHOOL_SLOTS.filter(s => s.kind === 'lesson')

function MonthGrid({ monthDate, monthEntries, todayStr }) {
  const year  = monthDate.getFullYear()
  const month = monthDate.getMonth()

  // Build week rows: start from Monday on or before 1st
  const firstDay  = new Date(year, month, 1)
  const lastDay   = new Date(year, month + 1, 0)
  const gridStart = getMonday(firstDay)

  const weeks = []
  let monday = new Date(gridStart)
  while (monday <= lastDay) {
    weeks.push(Array.from({ length: 5 }, (_, d) => addDays(monday, d)))
    monday = addDays(monday, 7)
  }

  const DAY_LABELS = ['Ma', 'Di', 'Wo', 'Do', 'Vr']

  return (
    <div style={SM.outer}>
      {/* Orange header row */}
      <div style={SM.headerRow}>
        {DAY_LABELS.map(d => (
          <div key={d} style={SM.headerCell}>{d}</div>
        ))}
      </div>

      {/* Week rows */}
      <div style={SM.body}>
        {weeks.map((days, wi) => (
          <div key={wi} style={SM.weekRow}>
            {days.map((date, di) => {
              const ds           = formatDate(date)
              const isToday      = ds === todayStr
              const isOtherMonth = date.getMonth() !== month
              const perUur       = monthEntries[ds] ?? {}

              return (
                <div
                  key={di}
                  style={{
                    ...SM.dayCell,
                    ...(isOtherMonth ? SM.dayCellOther : {}),
                    ...(di < 4 ? SM.dayCellBorderRight : {}),
                  }}
                >
                  {/* Date number — circle if today */}
                  <div style={{
                    ...SM.dayNum,
                    ...(isToday      ? SM.dayNumToday : {}),
                    ...(isOtherMonth ? SM.dayNumOther : {}),
                  }}>
                    {date.getDate()}
                  </div>

                  {/* Eén lijn per lesuur (uur 1 t/m 10), in de kleur van de status;
                      lichtgrijs als er voor dat uur niets is ingepland */}
                  <div style={SM.bars}>
                    {MAAND_UREN.map(uur => {
                      const color = perUur[uur.id]
                      return (
                        <div
                          key={uur.id}
                          title={`${uur.label}: ${color ? COLORS[color]?.label ?? color : 'niets ingepland'}`}
                          style={{ ...SM.bar, backgroundColor: color ? COLORS[color]?.border ?? '#ccc' : '#EDEBE7' }}
                        />
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

// Month grid styles
const SM = {
  outer: {
    flex: 1, overflow: 'hidden',
    display: 'flex', flexDirection: 'column',
    padding: '6px 20px 16px',
  },
  headerRow: {
    display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)',
    backgroundColor: '#F1EFEB',  // gedempt oranje, net als de dagkoppen van de week
    borderRadius: '10px 10px 0 0',
    overflow: 'hidden',
    flexShrink: 0,
  },
  headerCell: {
    padding: '9px 0',
    textAlign: 'center',
    fontSize: 12, fontWeight: 800,
    color: 'rgba(30,31,34,0.55)',
    textTransform: 'uppercase', letterSpacing: '0.06em',
  },
  body: {
    flex: 1, minHeight: 0, overflowX: 'hidden', overflowY: 'auto',
    border: '1px solid #F3D2A6',
    borderTop: 'none',
    borderRadius: '0 0 10px 10px',
  },
  weekRow: {
    display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)',
    borderBottom: '1px solid #EDEBE7',
  },
  dayCell: {
    minHeight: 76, padding: '7px 8px 6px',
    backgroundColor: '#fff',
    position: 'relative',
    overflow: 'hidden',
    // Datum links, de tien uurlijnen ernaast: zo blijft een dag compact
    display: 'flex', alignItems: 'flex-start', gap: 6,
  },
  dayCellBorderRight: { borderRight: '1px solid #EDEBE7' },
  dayCellOther: { backgroundColor: '#F7F6F3' },
  dayNum: {
    width: 26, height: 26,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: '50%',
    fontSize: 13, fontWeight: 600, color: '#1E1F22',
    marginBottom: 5, flexShrink: 0,
  },
  dayNumToday: { backgroundColor: '#2D82B5', color: '#fff', fontWeight: 800 },
  dayNumOther: { color: '#A8A59F' },
  bars: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 2 },
  bar: { height: 4, borderRadius: 2, width: '100%' },
}

// ── WeeksOverview: 6 weekplanningen naast/onder elkaar ─────────────────────────
// Opbouw: huidige week linksboven, volgende week rechtsboven; daaronder de
// volgende twee weken, enzovoort — 2 kolommen × 3 rijen, rij voor rij gevuld.
// Alleen-lezen overzicht (kleuren wijzigen doe je in de normale weekweergave).
function WeeksOverview({ weekStart, weeksEntries, studentRooster, todayStr }) {
  const weekStarts = Array.from({ length: 6 }, (_, i) => addDays(weekStart, i * 7))

  return (
    <div style={SW.outer}>
      <div style={SW.grid}>
        {weekStarts.map((ws, i) => (
          <WeekMiniCard
            key={i}
            weekStart={ws}
            entries={weeksEntries[i] ?? {}}
            studentRooster={studentRooster}
            todayStr={todayStr}
          />
        ))}
      </div>
    </div>
  )
}

function WeekMiniCard({ weekStart, entries, studentRooster, todayStr }) {
  const weekDates = getWeekDates(weekStart)
  const weekNum   = getWeekNumber(weekStart)
  const rangeLabel = `${weekStart.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} – ${addDays(weekStart, 4).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}`

  return (
    <div style={SW.card}>
      <div style={SW.cardHeader}>
        <span style={SW.cardWeekNum}>Week {weekNum}</span>
        <span style={SW.cardRange}>{rangeLabel}</span>
      </div>
      <div style={SW.cardScroll}>
        <table style={SW.table}>
          <thead>
            <tr>
              <th style={SW.corner} />
              {weekDates.map((date, i) => {
                const ds      = formatDate(date)
                const isToday = ds === todayStr
                return (
                  <th key={i} style={{ ...SW.dayHeader, ...(isToday ? SW.dayHeaderToday : {}) }}>
                    <div style={{ ...SW.dayName, ...(isToday ? SW.dayNameToday : {}) }}>{DAYS[i].label}</div>
                    <div style={{ ...SW.dayDate, ...(isToday ? SW.dayDateToday : {}) }}>{date.getDate()}</div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {SCHOOL_SLOTS.map(slot => {
              const isPause = slot.kind === 'pause'
              return (
                <tr key={slot.id}>
                  <td style={{ ...SW.rowLabel, ...(isPause ? SW.rowLabelPause : {}) }}>
                    {!isPause && <span style={SW.slotName}>{slot.label}</span>}
                  </td>
                  {weekDates.map((date, di) => {
                    const ds      = formatDate(date)
                    const key     = `${ds}|${slot.id}`
                    const entry   = entries[key]
                    const color   = entry?.color
                    const cdef    = color ? COLORS[color] : null
                    const isToday = ds === todayStr
                    const rooster = studentRooster[`${di}|${slot.id}`]
                    return (
                      <td
                        key={di}
                        style={{
                          ...SW.cell,
                          ...(isPause ? SW.cellPause : {}),
                          ...(isToday ? SW.cellToday : {}),
                          ...(cdef ? { backgroundColor: cdef.bg } : {}),
                        }}
                      >
                        {!isPause && (
                          cdef ? (
                            color === 'yellow'
                              ? <span style={{ ...SW.colorText, color: cdef.text }}>{cdef.label}</span>
                              : <div style={{ ...SW.statusBadge, backgroundColor: cdef.border }}>
                                  {STATUS_ABBR[color] ?? '?'}
                                </div>
                          ) : rooster?.vak ? (
                            <span style={SW.lesLabel}>{rooster.vak}</span>
                          ) : null
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// WeeksOverview styles
const SW = {
  outer: { flex: 1, overflow: 'auto', padding: '6px 20px 16px' },
  grid: {
    display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16,
  },
  card: {
    backgroundColor: '#fff', borderRadius: 20,
    border: '1px solid #F3D2A6', boxShadow: '0 1px 2px rgba(30,31,34,.04), 0 10px 30px rgba(30,31,34,.05)',
    overflow: 'hidden', display: 'flex', flexDirection: 'column',
  },
  cardHeader: {
    display: 'flex', alignItems: 'baseline', gap: 8,
    padding: '10px 14px', backgroundColor: '#F7F6F3',
    borderBottom: '1.5px solid #E7E4DE',
  },
  cardWeekNum: { fontSize: 12, fontWeight: 800, color: '#2D82B5', textTransform: 'uppercase', letterSpacing: '0.04em' },
  cardRange: { fontSize: 12, color: '#77756F' },
  cardScroll: { overflowX: 'auto' },
  table: { borderCollapse: 'separate', borderSpacing: 0, width: '100%', tableLayout: 'fixed' },
  corner: { width: 70, minWidth: 70, padding: 0, borderBottom: '1px solid #E7E4DE', backgroundColor: '#F7F6F3' },
  // Gedempt oranje, net als de dagkoppen in de normale weekweergave.
  dayHeader: {
    padding: '5px 2px', textAlign: 'center',
    background: 'linear-gradient(135deg, #F1EFEB 0%, #F1EFEB 100%)',
    borderBottom: '1px solid #E7E4DE', borderLeft: '1px solid #E7E4DE',
    minWidth: 44,
  },
  dayHeaderToday: { background: 'linear-gradient(135deg, #FDF1DA 0%, #FDF1DA 100%)' },
  dayName: { fontSize: 9, fontWeight: 700, color: 'rgba(30,31,34,0.55)', textTransform: 'uppercase' },
  dayNameToday: { color: '#1E1F22' },
  dayDate: { fontSize: 12, fontWeight: 700, color: '#1E1F22' },
  dayDateToday: { color: '#1E1F22' },
  rowLabel: {
    width: 70, minWidth: 70, padding: '0 8px',
    borderBottom: '1px solid #F7F6F3', backgroundColor: '#F7F6F3',
  },
  rowLabelPause: { backgroundColor: '#F7F6F3' },
  slotName: { fontSize: 9, fontWeight: 700, color: '#666' },
  cell: {
    height: 22, padding: 0, textAlign: 'center',
    borderBottom: '1px solid #F7F6F3', borderLeft: '1px solid #EDEBE7',
    verticalAlign: 'middle',
  },
  cellPause: { backgroundColor: '#F7F6F3' },
  cellToday: { backgroundColor: '#FFFAF0' },
  colorText: { fontSize: 8, fontWeight: 700 },
  statusBadge: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    minWidth: 15, height: 15, borderRadius: 8,
    fontSize: 8, fontWeight: 800, color: '#fff', padding: '0 3px',
  },
  lesLabel: { fontSize: 8, fontWeight: 600, color: '#A8A59F', textTransform: 'uppercase' },
}

// ── Stijlen ────────────────────────────────────────────────────────────────────
// Letter in het statusbolletje (de T komt drie keer voor, daarom daar twee letters)
const STATUS_LETTER = { green: 'A', red: 'Tr', blue: 'R', purple: 'W', yellow: 'To', orange: 'Tn', rose: 'O' }


const S = {
  page: {
    display: 'flex', flexDirection: 'column', height: '100vh',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    backgroundColor: '#F7F6F3', overflow: 'hidden',
  },

  // 2. Leerlingenbalk
  studentBar: {
    backgroundColor: '#F7F6F3',
  },
  studentBarInner: {
    display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
    padding: '2px 20px',
  },
  // Zoekveld in de leerlingenlijst — oranje omlijnd
  stuSearchWrap: {
    display: 'flex', alignItems: 'center', gap: 6,
    border: '1.5px solid #D9D6D0', borderRadius: 8,
    padding: '5px 10px', backgroundColor: '#fff',
    minWidth: 200,
  },
  stuSearchIcon: { fontSize: 14, flexShrink: 0, color: '#A8A59F' },
  stuSearchInput: {
    border: 'none', outline: 'none', background: 'transparent',
    fontSize: 14, fontWeight: 500, color: '#1E1F22',
    fontFamily: 'inherit', flex: 1, minWidth: 0,
  },
  leerlingBtn: {
    width: 32, height: 32, padding: 0, borderRadius: 8,
    border: '1.5px solid #F3D2A6', background: '#fff', cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  // Naam van de leerling: oranje een kwart zo fel, net als de dagkoppen
  stuNameChip: {
    fontSize: 15, fontWeight: 800, color: '#1E1F22',
    padding: '4px 12px', borderRadius: 100,
    backgroundColor: '#F1EFEB', border: '1.5px solid #E7E4DE',
    letterSpacing: '-0.01em',
  },
  stuListItem: {
    padding: '12px 20px', cursor: 'pointer',
    display: 'flex', alignItems: 'center', flexWrap: 'wrap',
    borderBottom: '1px solid #F7F6F3',
    transition: 'background .1s',
  },
  vakChip: {
    fontSize: 11, fontWeight: 700, padding: '2px 8px',
    borderRadius: 100, backgroundColor: '#E5EFF6', color: '#2D82B5',
    border: '1px solid #D6E6F1',
  },
  // Losgekoppeld van de zoekbalk/Leerling-knop ervoor; een zachte oranje gloed
  // laat zien dat naam + klas/vakken bij elkaar horen.
  studentMeta: {
    display: 'flex', alignItems: 'stretch', gap: 14,
    padding: '4px 16px',
    // Zachte oranje gloed, met dezelfde oranje rand als het zoekveld en de knop Leerling
    background: 'radial-gradient(ellipse closest-side at center, rgba(45,130,181,0.12) 0%, rgba(45,130,181,0.06) 60%, rgba(247,246,243,0) 100%)',
    border: '1.5px solid #D9D6D0', borderRadius: 8,
  },
  // Icoonknoppen rechts boven het rooster (Huiswerk)
  icoonKnoppen: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, marginTop: 10, paddingTop: 10, borderTop: '1px solid #E7E4DE' },
  icoonBtn: {
    width: 26, height: 26, borderRadius: 7,
    border: '1.5px solid #D9D6D0', background: '#fff', cursor: 'pointer',
    fontSize: 14, lineHeight: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
  },
  // Pijlen links en rechts van het leerlingvak (zelfde knoppen als de weekzoeker)
  stuNav: { display: 'flex', alignItems: 'center', gap: 8, marginLeft: 8 },
  stuNavUit: { opacity: 0.35, cursor: 'default' },
  stuMetaLinks: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 },
  stuMetaRechts: {
    display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
    justifyContent: 'space-between', gap: 4, flexShrink: 0,
  },
  // Sport rechtsboven, in een eigen (rustig blauwe) kleur
  sportChip: {
    fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 100,
    backgroundColor: '#EAF1FA', color: '#3B6FB0', border: '1px solid #C7D9F0',
    whiteSpace: 'nowrap',
  },
  stuMetaRow1: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  stuMetaRow2: { display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  metaChipSmall: {
    fontSize: 11, fontWeight: 700, padding: '2px 9px',
    borderRadius: 100, backgroundColor: '#E5EFF6', color: '#2D82B5',
    border: '1px solid #D6E6F1',
  },
  periodChip: {
    fontSize: 11, fontWeight: 700, padding: '2px 9px',
    borderRadius: 100, backgroundColor: '#226A95', color: '#fff',
    border: '1px solid #226A95',
  },
  metaChip: {
    fontSize: 12, fontWeight: 600, padding: '3px 10px',
    borderRadius: 100, backgroundColor: '#E5EFF6', color: '#2D82B5',
    border: '1px solid #D6E6F1',
  },
  pwsDotsWrap: {
    display: 'flex', alignItems: 'center', gap: 5,
    backgroundColor: '#FFF5F5', border: '1px solid #F5C9C9',
    borderRadius: 100, padding: '2px 9px 2px 7px',
  },
  pwsLabel: {
    fontSize: 10, fontWeight: 800, color: '#DC3545',
    textTransform: 'uppercase', letterSpacing: '0.04em', marginRight: 2,
  },
  pwsDot: {
    width: 11, height: 11, borderRadius: '50%', padding: 0,
    flexShrink: 0, display: 'block',
    transition: 'background .15s, transform .1s',
  },
  pwsTooltip: {
    position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)',
    marginTop: 7, backgroundColor: '#1E1F22', color: '#fff',
    fontSize: 11, fontWeight: 600, padding: '4px 9px', borderRadius: 6,
    whiteSpace: 'nowrap', zIndex: 50, pointerEvents: 'none',
    boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
  },
  pwsTooltipArrow: {
    position: 'absolute', bottom: '100%', left: '50%', transform: 'translateX(-50%)',
    width: 0, height: 0,
    borderLeft: '4px solid transparent', borderRight: '4px solid transparent',
    borderBottom: '4px solid #1E1F22',
  },

  // Rooster + potlood knoppen wrapper — nu bij de leerlingnaam, in de oranje kaderbox
  stuMetaActions: {
    display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
  },
  // Icoon-only knop (geen tekst meer) voor het standaard rooster
  roosterBtn: {
    width: 30, height: 30, borderRadius: 8,
    border: '2px solid #E7E4DE', background: '#fff',
    fontSize: 14, lineHeight: 1, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    transition: 'border-color .15s, background .15s',
    flexShrink: 0,
  },

  // Potlood-knop
  editBtn: {
    width: 30, height: 30, borderRadius: 8,
    border: '2px solid #E7E4DE', background: '#fff',
    fontSize: 14, lineHeight: 1, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    transition: 'border-color .15s, background .15s',
    flexShrink: 0,
  },
  editBtnOn: {
    borderColor: '#2D82B5', background: '#E5EFF6',
    boxShadow: '0 0 0 2px #2D82B544',
  },

  // 3. Weekkiezer — grijsachtige balk (zelfde tint als achter de weekplanning),
  // loopt zonder lijn door in de statuslegenda eronder.
  weekBar: {
    display: 'flex', alignItems: 'center',
    padding: '0 20px', backgroundColor: '#F7F6F3',
    gap: 12,
  },
  // Lege flex-spacers links/rechts van de balk — zorgen dat de balk echt
  // gecentreerd staat, ongeacht de breedte van de knoppen rechts.
  weekBarSide: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' },
  // Boven de legendarij (die met een negatieve marge over deze knoppen heen
  // schuift), anders vangt die rij de klikken op Vandaag / Maand / Week af.
  weekSideBtns: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
    position: 'relative', zIndex: 2,
  },
  // Weekzoeker met daaronder de knoppen Vandaag / Maand / Week
  weekMidden: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, flexShrink: 0 },
  // Gecentreerde weekkiezer zonder harde vorm: een lichte oranje gloed.
  weekPill: {
    display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0,
    // Zachte oranje gloed die zonder rand overloopt in de grijze achtergrond
    background: 'radial-gradient(ellipse closest-side at center, rgba(217,98,11,0.16) 0%, rgba(217,98,11,0.07) 60%, rgba(247,246,243,0) 100%)',
    padding: '2px 56px',
  },
  weekArrowBtn: {
    width: 32, height: 32, borderRadius: 8,
    border: 'none', backgroundColor: 'rgba(45,130,181,0.10)',
    fontSize: 15, fontWeight: 700, cursor: 'pointer',
    color: '#2D82B5', fontFamily: 'inherit',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  // Pijlen van de weekkiezer: oranje, zelfde doorzichtigheid als weekArrowBtn
  weekPijl: {
    width: 32, height: 32, borderRadius: 8,
    border: 'none', backgroundColor: 'rgba(217,98,11,0.10)',
    fontSize: 15, fontWeight: 700, cursor: 'pointer',
    color: '#D9620B', fontFamily: 'inherit',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  weekCenter: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, minWidth: 150 },
  weekNumBadge: {
    fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
    color: '#D9620B', backgroundColor: 'rgba(255,255,255,0.7)', padding: '2px 10px',
    borderRadius: 100, border: 'none',
  },
  weekRange: { fontSize: 14, fontWeight: 500, color: '#4A4843' },
  // Half zo groot als voorheen
  todayBtn: {
    padding: '1px 8px', border: '1.5px solid #D9620B', borderRadius: 6,
    backgroundColor: '#D9620B', color: '#fff',
    fontSize: 10, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', lineHeight: '14px',
  },
  // Maand/Week-knop in inactieve staat
  maandBtnInactive: {
    backgroundColor: '#fff', color: '#D9620B',
  },

  // 4. Grid
  // gridOuter vult de rest van het scherm en is zelf een flex-kolom. gridFrame
  // en gridScroll zijn zo hoog als de tabel (de doos stopt direct na Uur 10),
  // maar krimpen mee als het scherm lager is (flex-shrink + minHeight:0); de
  // tabel scrolt dan intern, zodat ook Uur 9 en 10 bereikbaar blijven.
  // (maxHeight:'100%' werkte niet: een percentage van een ouder zonder vaste
  // hoogte telt niet, waardoor de onderste uren werden afgesneden.)
  gridOuter: {
    flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden', padding: '3px 16px 16px',
    display: 'flex', flexDirection: 'column',
  },
  gridFrame: {
    background: '#F7F6F3',
    flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column',
    borderRadius: 20, overflow: 'hidden',
    border: '1px solid #F3D2A6', boxShadow: '0 1px 2px rgba(30,31,34,.04), 0 10px 30px rgba(30,31,34,.05)',
  },
  gridScroll: { flex: '0 1 auto', minHeight: 0, overflow: 'auto' },
  // Variant voor als ochtend/avond aan staan: de tabel is dan vrijwel altijd
  // hoger dan het scherm, dus deze vult de beschikbare hoogte volledig en
  // scrollt intern.
  // Rooster met links de statuskolom
  gridRij: { flex: '0 1 auto', minHeight: 0, display: 'flex', gap: 8 },
  statusKolom: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7, paddingTop: 10, flexShrink: 0, alignSelf: 'flex-start' },
  statusPlek: { position: 'relative', display: 'flex', alignItems: 'center' },
  statusBol: {
    width: 22, height: 22, borderRadius: '50%', color: '#fff', cursor: 'default',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 10, fontWeight: 800, letterSpacing: '-0.02em', boxShadow: '0 1px 2px rgba(30,31,34,.15)',
  },
  statusNaam: {
    position: 'absolute', right: 28, top: '50%', transform: 'translateY(-50%)', zIndex: 20,
    whiteSpace: 'nowrap', fontSize: 11.5, fontWeight: 700, padding: '3px 9px',
    borderRadius: 100, border: '1px solid', boxShadow: '0 2px 8px rgba(30,31,34,.12)', pointerEvents: 'none',
  },
  gridFrameTall: {
    background: '#F7F6F3',
    flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column',
    borderRadius: 20, overflow: 'hidden',
    border: '1px solid #F3D2A6', boxShadow: '0 1px 2px rgba(30,31,34,.04), 0 10px 30px rgba(30,31,34,.05)',
  },
  gridScrollTall: { flex: 1, minHeight: 0, overflow: 'auto' },
  loadingOverlay: {
    position: 'absolute', inset: 0, backgroundColor: 'rgba(247,246,243,0.75)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 14, color: '#77756F', zIndex: 10,
  },
  // borderCollapse: separate + borderSpacing: 0 geeft schone, onafhankelijke borders
  // die niet "doorschijnen" bij sticky cellen (borderCollapse: collapse heeft een
  // bekende browser-bug met position: sticky).
  table: { borderCollapse: 'separate', borderSpacing: '4px 3px', width: '100%', tableLayout: 'fixed' },

  cornerCell: {
    position: 'sticky', top: 0, left: 0, zIndex: 4,
    width: 110, minWidth: 110,
    padding: 0,  // expliciet nul — anders voegt browser default th-padding toe aan de kolombreedte
    background: '#F7F6F3',
    boxShadow: '0 1px 0 0 #E7E4DE',
  },
  cornerBtns: {
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    gap: 6, padding: '0 6px',
  },
  cornerBtn: {
    width: 30, height: 30, borderRadius: 7,
    border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 15, lineHeight: 1, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    flexShrink: 0, transition: 'background .15s, border-color .15s',
  },
  cornerBtnOn: {
    background: '#E5EFF6', borderColor: '#2D82B5',
  },

  // Dagkoppen: grijze achtergrond; elke dag een eigen vak met een oranje rand
  dayHeader: {
    position: 'sticky', top: 0, zIndex: 3,
    background: '#F7F6F3',
    boxShadow: '0 1px 0 0 #E7E4DE',
    padding: '6px 4px',
    textAlign: 'center',
    minWidth: 100,
  },
  dagKopVak: {
    position: 'relative', overflow: 'hidden',
    border: '1.5px solid #D9D6D0', borderRadius: 8,
    padding: '7px 4px 8px',
    // Dag en datum naast elkaar
    display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 7, flexWrap: 'wrap',
  },
  dayHeaderToday: {},
  dayHeaderWeekend: {},
  toetsweek: {
    position: 'absolute', top: 5, right: 6, maxWidth: '45%', padding: '2px 7px', borderRadius: 6,
    background: '#D92D20', color: '#fff', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: 1.5,
  },
  dayName: { fontSize: 12, fontWeight: 700, color: 'rgba(30,31,34,0.55)', textTransform: 'uppercase', letterSpacing: '0.05em' },
  dayNameToday: { color: '#1E1F22' },
  // Datum in pastel oranje
  dayDate: { fontSize: 15, fontWeight: 700, color: '#E89A3C' },
  dayDateToday: { color: '#E89A3C' },
  todayLine: {
    position: 'absolute', bottom: 0, left: '10%', right: '10%',
    height: 3, backgroundColor: '#2D82B5', borderRadius: 2,
  },

  rowLabel: {
    position: 'sticky', left: 0, zIndex: 2,
    background: 'linear-gradient(to right, #F7F6F3 calc(100% - 2px), #D9D6D0 calc(100% - 2px))',
    borderBottom: '1px solid #E7E4DE',
    borderRadius: '8px 0 0 8px',
    // Geen display:flex en geen padding op de <td> zelf — die staan op rowLabelInner.
    // display:flex op een <td> kan in Chrome/Safari het tabel-layout algoritme overrulen,
    // waardoor de cel breder wordt dan de kolom en over maandag-cellen schuift.
    padding: 0,
    width: 110, minWidth: 110,
  },
  // Wrapper div voor flex-layout in de rijlabelcel
  rowLabelInner: {
    display: 'flex', flexDirection: 'column', justifyContent: 'center',
    padding: '0 8px',
    height: '100%',
    overflow: 'hidden',
  },
  rowLabelPause: {
    background: 'linear-gradient(to right, #F1EFEB calc(100% - 2px), #D9D6D0 calc(100% - 2px))',
  },
  rowLabelExtra: {
    background: 'linear-gradient(to right, #F7F6F3 calc(100% - 2px), #D9D6D0 calc(100% - 2px))',
  },
  slotName: { fontSize: 11, fontWeight: 700, color: '#444' },
  slotTime: { fontSize: 10, color: '#A8A59F', marginTop: 1 },

  // Elk uur een afgerond kaartje met een lichte schaduw, alsof het op de planning ligt
  cell: {
    borderRadius: 10,
    boxShadow: '0 1px 2px rgba(30,31,34,.07), 0 2px 6px rgba(30,31,34,.05)',
    backgroundColor: '#fff',
    // Geen position:relative hier — die zit op cellInner zodat de sticky
    // rijlabel (zIndex:2) altijd boven de datacellen blijft.
    verticalAlign: 'middle',
    transition: 'background-color 0.1s',
  },
  // Binnenste wrapper als anchor voor absolute gepositioneerde kinderen
  cellInner: {
    position: 'relative',
    width: '100%',
    height: '100%',
    borderRadius: 10,
    display: 'flex',
    alignItems: 'center',
    overflow: 'hidden',
  },
  cellToday: { backgroundColor: '#FFFAF0' },
  cellPause: { backgroundColor: '#EFEDE9', boxShadow: 'none' },
  cellExtra: { backgroundColor: '#F7F6F3' },
  cellWeekend: { backgroundColor: '#F4F2EE' },

  colorStripe: {
    position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, borderRadius: '0 2px 2px 0',
  },
  colorText: {
    fontSize: 10, fontWeight: 700, paddingLeft: 8,
    letterSpacing: '0.02em', userSelect: 'none',
  },
  statusBadge: {
    position: 'absolute', top: 4, left: 8,
    minWidth: 18, height: 18, borderRadius: 9,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 9, fontWeight: 800, color: '#fff',
    padding: '0 4px', letterSpacing: '0.01em', userSelect: 'none',
  },
  lesLabel: {
    fontSize: 9, fontWeight: 700, paddingLeft: 8,
    color: '#77756F', letterSpacing: '0.03em', userSelect: 'none',
    textTransform: 'uppercase',
  },
  savingPulse: {
    position: 'absolute', top: 4, right: 4,
    width: 6, height: 6, borderRadius: '50%', backgroundColor: '#2D82B5',
  },

  // Huiswerk-bolletjes rechts in het uur (afkomstig uit de Huiswerkplanner) —
  // eigen, opvallende oranje tint, net als in de Huiswerkplanner zelf.
  hwBadgeCol: {
    marginLeft: 'auto', display: 'flex', flexDirection: 'column',
    alignItems: 'flex-end', gap: 2, padding: '2px 4px', flexShrink: 0,
  },
  hwBadge: {
    fontSize: 9, fontWeight: 800, color: '#8A5605',
    backgroundColor: '#FDF1DA', border: '1px solid #F4D79A',
    borderRadius: 20, padding: '2px 6px', whiteSpace: 'nowrap',
    display: 'inline-flex', alignItems: 'center', gap: 3,
  },
  hwTerug: {
    border: 'none', background: 'none', padding: 0, margin: 0, cursor: 'pointer',
    fontSize: 11, lineHeight: 1, color: '#8A5605', fontWeight: 800,
  },

  // Docent-bolletjes linksonder in het uur: een docent geeft les aan de klas (Zermelo)
  docentDots: {
    position: 'absolute', left: 8, bottom: 3,
    display: 'flex', gap: 3, alignItems: 'center',
  },
  docentDotLes: {
    width: 8, height: 8, borderRadius: '50%', boxSizing: 'border-box',
    border: '1.5px solid #6F42C1', backgroundColor: '#6F42C1', cursor: 'help',
  },

  // Kleur-rondjes in edit-mode
  dotRow: {
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    gap: 4, padding: '0 6px', flex: 1, minWidth: 0,
  },
  dotRowExtra: { gap: 3 },
  // Opmerkingenveld achter de kleur-rondjes (bewerkstand)
  noteInput: {
    flex: 1, minWidth: 36, height: 20, marginLeft: 4, padding: '0 6px',
    border: '1px solid #E7E4DE', borderRadius: 6, background: 'rgba(255,255,255,0.85)',
    fontSize: 10.5, fontFamily: 'inherit', color: '#333', outline: 'none',
  },
  // Opmerking in het uur, buiten de bewerkstand
  toetsKaart: {
    position: 'absolute', zIndex: 1, boxSizing: 'border-box', overflow: 'hidden',
    background: '#FFF6D6', border: '1.5px solid #FFC107', borderLeft: '5px solid #FFC107', borderRadius: 10,
    boxShadow: '0 2px 8px rgba(133,100,4,.18)', padding: '3px 7px', textAlign: 'left',
    display: 'flex', flexDirection: 'column', gap: 1, cursor: 'default',
  },
  toetsKaartKop: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
  toetsKaartLabel: { fontSize: 10, fontWeight: 800, color: '#856404', textTransform: 'uppercase', letterSpacing: '0.04em' },
  toetsKaartTijd: { fontSize: 10, fontWeight: 600, color: '#856404', whiteSpace: 'nowrap' },
  toetsKaartPta: { fontSize: 9, fontWeight: 800, color: '#fff', background: '#2D82B5', borderRadius: 4, padding: '0 4px', marginLeft: 'auto' },
  toetsKaartVak: { fontSize: 11, color: '#3D2F00', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 },
  noteLabel: {
    fontSize: 10, color: '#555', fontStyle: 'italic', paddingLeft: 6,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flexShrink: 1,
  },
  toetsBtn: {
    border: 'none', background: 'none', padding: 0, cursor: 'pointer', flexShrink: 0,
    fontSize: 14, lineHeight: 1, opacity: 0.6, borderRadius: 4,
  },
  toetsBtnAan: { opacity: 1, outline: '2px solid #FFC107', outlineOffset: 1 },
  dot: {
    width: 14, height: 14, borderRadius: '50%',
    border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0,
    transition: 'transform .1s, opacity .1s',
  },

  neoVast: { position: 'fixed', left: 16, bottom: 14, zIndex: 50, width: 96, display: 'flex', justifyContent: 'center' },

  // ── 6. Standaard rooster modal ──────────────────────────────────────────────
  modalOverlay: {
    position: 'fixed', inset: 0, zIndex: 100,
    backgroundColor: 'rgba(0,0,0,0.45)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    padding: 20,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 16,
    boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
    display: 'flex', flexDirection: 'column',
    maxHeight: '90vh', width: '100%', maxWidth: 680,
    overflow: 'hidden',
  },
  modalHeader: {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
    gap: 12, padding: '20px 24px 16px',
    borderBottom: '2px solid #F7F6F3',
  },
  modalTitle: {
    fontSize: 17, fontWeight: 700, color: '#1E1F22', marginBottom: 4,
  },
  modalSub: {
    fontSize: 13, color: '#77756F', lineHeight: 1.4,
  },
  modalClose: {
    width: 32, height: 32, borderRadius: 8, flexShrink: 0,
    border: '2px solid #E7E4DE', background: '#fff',
    fontSize: 14, cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center', color: '#666',
  },
  modalBody: {
    flex: 1, overflowY: 'auto', padding: '0 24px',
  },
  modalFooter: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, flexWrap: 'wrap',
    padding: '14px 24px 18px',
    borderTop: '2px solid #F7F6F3',
  },
  modalLegend: {
    display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    fontSize: 11, color: '#555', fontWeight: 600,
  },
  modalLegendItem: {
    display: 'flex', alignItems: 'center', gap: 4,
  },
  cancelBtn: {
    padding: '9px 18px', border: '2px solid #E7E4DE', borderRadius: 8,
    background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer',
    color: '#555', fontFamily: 'inherit',
  },
  saveBigBtn: {
    padding: '9px 22px', border: '2px solid #2D82B5', borderRadius: 8,
    background: '#2D82B5', color: '#fff',
    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
    transition: 'opacity .15s',
  },

  // Default rooster grid (in popup)
  defTable: {
    borderCollapse: 'separate', borderSpacing: 0,
    width: '100%', tableLayout: 'fixed',
    margin: '12px 0',
  },
  defCorner: {
    width: 110, padding: 0,
    borderBottom: '2px solid #E7E4DE',
  },
  defDayHead: {
    textAlign: 'center', padding: '8px 4px',
    fontSize: 12, fontWeight: 700, color: '#555',
    textTransform: 'uppercase', letterSpacing: '0.06em',
    borderBottom: '2px solid #E7E4DE',
    borderLeft: '1px solid #E7E4DE',
  },
  defRowLabel: {
    width: 110, padding: 0,
    borderBottom: '1px solid #EDEBE7',
    backgroundColor: '#F7F6F3',
    // geen display:flex op de <td> — staat in de JSX op een inner div via rowLabelInner
  },
  defRowLabelPause: {
    backgroundColor: '#F1EFEB',
    borderBottom: '1px solid #D9D6D0',
  },
  defCell: {
    height: 36, padding: '0 4px',
    borderBottom: '1px solid #EDEBE7',
    borderLeft: '1px solid #EDEBE7',
    backgroundColor: '#F7F6F3',
    transition: 'background-color .1s',
    verticalAlign: 'middle',
  },
  defCellPause: {
    backgroundColor: '#F1EFEB',
    borderBottom: '1px solid #D9D6D0',
    cursor: 'default !important',
  },
  defCellContent: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
  },
  defDot: {
    width: 8, height: 8, borderRadius: '50%', flexShrink: 0,
  },
}
