import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import { useSchoolYear } from '../contexts/SchoolYearContext'
import { SCHOOL_SLOTS, DAYS, getMonday, addDays, formatDate, getWeekNumber } from '../lib/slots'
import AppBar from '../components/AppBar'
import { P } from '../lib/pagina'

// Aanwezigheidslijst (uit de weekplanning-app): per dag de leerlingen die op
// school worden verwacht (niet de hele dag training, wedstrijd of toernooi),
// met aanwezig / afwezig / wijziging en een opmerking. Export naar Excel.

const LESUREN = SCHOOL_SLOTS.filter(s => s.kind === 'lesson')
const WEG = new Set(['red', 'purple', 'orange'])
const STATUS = {
  ok: { teken: '✓', label: 'Aanwezig', kleur: '#28A745', bg: '#D4EDDA' },
  nok: { teken: '✕', label: 'Afwezig', kleur: '#DC3545', bg: '#F8D7DA' },
  mod: { teken: '●', label: 'Wijziging (te laat, eerder weg)', kleur: '#FD7E14', bg: '#FFE5D0' },
}

export default function Aanwezigheid() {
  const navigate = useNavigate()
  const { activeYear } = useSchoolYear()
  const [weekStart, setWeekStart] = useState(() => getMonday(new Date()))
  const [dag, setDag] = useState(() => Math.min(4, Math.max(0, (new Date().getDay() + 6) % 7)))
  const [leerlingen, setLeerlingen] = useState([])
  const [planning, setPlanning] = useState({})     // student_id → { slot_id: color }
  const [aanw, setAanw] = useState({})             // student_id → rij
  const [geladen, setGeladen] = useState(false)
  const [exporteren, setExporteren] = useState(false)
  const [fout, setFout] = useState(null)

  const datum = formatDate(addDays(weekStart, dag))

  useEffect(() => {
    supabase.from('students').select('id, name, klass, sport').order('name').then(({ data }) => setLeerlingen(data ?? []))
  }, [])

  useEffect(() => {
    setGeladen(false)
    Promise.all([
      supabase.from('schedule_entries').select('student_id, slot_id, color').eq('date', datum).like('slot_id', 'u%'),
      supabase.from('aanwezigheid').select('*').eq('datum', datum),
    ]).then(([p, a]) => {
      const map = {}
      ;(p.data ?? []).forEach(r => { if (r.color) (map[r.student_id] ??= {})[r.slot_id] = r.color })
      setPlanning(map)
      setAanw(Object.fromEntries((a.data ?? []).map(r => [r.student_id, r])))
      setGeladen(true)
    })
  }, [datum])

  // Lesuren op school (niet weg) en de tijd van eerste tot laatste
  const opSchool = (id) => LESUREN.filter(u => !WEG.has(planning[id]?.[u.id]))
  const verwacht = useMemo(() => leerlingen.filter(s => opSchool(s.id).length > 0), [leerlingen, planning])   // eslint-disable-line react-hooks/exhaustive-deps

  async function zet(stu, status, notitie) {
    const oud = aanw[stu.id]
    setFout(null)
    if (!status) {
      setAanw(a => { const n = { ...a }; delete n[stu.id]; return n })
      const { error } = await supabase.from('aanwezigheid').delete().eq('student_id', stu.id).eq('datum', datum)
      if (error) { setFout(error.message); setAanw(a => ({ ...a, [stu.id]: oud })) }
      return
    }
    const rij = { student_id: stu.id, datum, aanwezig: status !== 'nok', status, notitie: status === 'mod' ? (notitie ?? oud?.notitie ?? null) : null }
    setAanw(a => ({ ...a, [stu.id]: rij }))
    const { error } = await supabase.from('aanwezigheid').upsert(rij, { onConflict: 'student_id,datum' })
    if (error) { setFout(error.message); setAanw(a => { const n = { ...a }; oud ? (n[stu.id] = oud) : delete n[stu.id]; return n }) }
  }

  async function exporteer() {
    setExporteren(true); setFout(null)
    const van = activeYear?.year_from ?? `${new Date().getFullYear() - (new Date().getMonth() < 7 ? 1 : 0)}-08-01`
    const tot = activeYear?.year_to ?? formatDate(new Date())
    const { data, error } = await supabase.rpc('aanwezigheid_export', { p_van: van, p_tot: tot < formatDate(new Date()) ? tot : formatDate(new Date()) })
    setExporteren(false)
    if (error) { setFout(error.message); return }
    const kop = ['Leerling', 'Klas', ...data.weken.map(w => w.replace(/^(\d{4})-W(\d+)$/, (_, j, n) => `W${Number(n)}'${j.slice(2)}`)), 'Totaal']
    const blad = (veld) => {
      const rows = [kop, ...data.leerlingen.map(l => {
        const waarden = data.weken.map(w => l[veld][w] ?? '')
        return [l.naam, l.klas ?? '', ...waarden, waarden.reduce((t, v) => t + (Number(v) || 0), 0)]
      })]
      const ws = XLSX.utils.aoa_to_sheet(rows)
      ws['!cols'] = [{ wch: 24 }, { wch: 8 }, ...data.weken.map(() => ({ wch: 8 })), { wch: 9 }]
      return ws
    }
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, blad('verwacht'), 'Verwacht')
    XLSX.utils.book_append_sheet(wb, blad('aanwezig'), 'Aanwezig')
    XLSX.utils.book_append_sheet(wb, blad('afwezig'), 'Afwezig')
    XLSX.utils.book_append_sheet(wb, blad('wijziging'), 'Wijziging')
    XLSX.writeFile(wb, `Aanwezigheid ${activeYear?.label ?? ''}`.trim() + '.xlsx')
  }

  const doorgegeven = verwacht.filter(s => aanw[s.id]).length

  return (
    <div style={P.page}>
      <AppBar product="plan_it" backTo="/" />
      <div style={P.inhoud}>
        <div style={P.kopRij}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={P.titel}>Aanwezigheid</h1>
            <p style={P.sub}>Leerlingen die op school worden verwacht · {doorgegeven} van {verwacht.length} doorgegeven</p>
          </div>
          <button style={P.knop} onClick={exporteer} disabled={exporteren}>{exporteren ? 'Bezig…' : 'Exporteren naar Excel'}</button>
        </div>

        <div style={{ ...P.kaart, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button style={P.knop} onClick={() => setWeekStart(w => addDays(w, -7))} aria-label="Vorige week">←</button>
          <b style={{ minWidth: 80, textAlign: 'center' }}>Week {getWeekNumber(weekStart)}</b>
          <button style={P.knop} onClick={() => setWeekStart(w => addDays(w, 7))} aria-label="Volgende week">→</button>
          <button style={P.knop} onClick={() => { setWeekStart(getMonday(new Date())); setDag(Math.min(4, (new Date().getDay() + 6) % 7)) }}>Vandaag</button>
          <span style={{ flex: 1 }} />
          {DAYS.map((d, i) => {
            const ds = formatDate(addDays(weekStart, i))
            const aan = i === dag
            return (
              <button key={d.key} onClick={() => setDag(i)}
                style={{ ...P.knop, ...(aan ? { background: '#1E1F22', color: '#fff', borderColor: '#1E1F22' } : {}), ...(ds === formatDate(new Date()) && !aan ? { borderColor: '#2D82B5' } : {}) }}>
                {d.label} <span style={{ fontWeight: 400, opacity: 0.7 }}>{addDays(weekStart, i).getDate()}</span>
              </button>
            )
          })}
        </div>
        {fout && <p style={P.fout}>{fout}</p>}

        <div style={P.kaart}>
          {!geladen && <p style={P.leeg}>Laden…</p>}
          {geladen && verwacht.length === 0 && <p style={P.leeg}>Geen leerlingen verwacht op deze dag (iedereen de hele dag training, wedstrijd of toernooi).</p>}
          {geladen && verwacht.map(s => {
            const uren = opSchool(s.id)
            const rij = aanw[s.id]
            const status = rij?.status ?? (rij ? (rij.aanwezig ? 'ok' : 'nok') : null)
            return (
              <div key={s.id} style={{ borderTop: '1px solid #EFEDE9', padding: '10px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <button type="button" onClick={() => navigate(`/week?leerling=${s.id}&datum=${datum}`)}
                      style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 600, cursor: 'pointer', color: '#1E1F22' }}>{s.name}</button>
                    <span style={{ ...P.klein, marginLeft: 8 }}>{[s.klass, s.sport].filter(Boolean).join(' · ')}</span>
                    <div style={P.klein}>
                      {uren[0].time.split('–')[0]} – {uren.at(-1).time.split('–')[1]} · {uren.length} lesuur{uren.length === 1 ? '' : 'en'} op school
                    </div>
                  </div>
                  {Object.entries(STATUS).map(([k, st]) => (
                    <button key={k} type="button" title={st.label} aria-label={`${s.name}: ${st.label}`} aria-pressed={status === k}
                      onClick={() => zet(s, status === k ? null : k)}
                      style={{
                        width: 36, height: 36, borderRadius: '50%', fontSize: 15, fontWeight: 700, cursor: 'pointer',
                        border: `1.5px solid ${status === k ? st.kleur : '#E7E4DE'}`,
                        background: status === k ? st.kleur : '#fff', color: status === k ? '#fff' : st.kleur,
                      }}>{st.teken}</button>
                  ))}
                </div>
                {status === 'mod' && (
                  <input key={`${s.id}|${datum}`} defaultValue={rij?.notitie ?? ''} placeholder="Opmerking over de wijziging…" maxLength={500}
                    onBlur={e => { if ((e.target.value || null) !== (rij?.notitie ?? null)) zet(s, 'mod', e.target.value.trim() || null) }}
                    style={{ ...P.input, width: '100%', marginTop: 8 }} />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
