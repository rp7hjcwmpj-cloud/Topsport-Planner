import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { COLORS, SCHOOL_SLOTS, MORNING_SLOTS, EVENING_SLOTS, addDays } from '../lib/slots'
import { klasTekst } from '../lib/leerling'
import AppBar from '../components/AppBar'
import { P } from '../lib/pagina'

// Wijzigingslog (uit de weekplanning-app): elke wijziging in de planning door
// een medewerker wordt door de server vastgelegd. Nieuw sinds je laatste
// bezoek staat bovenaan gemarkeerd.

const SLOTS = Object.fromEntries([...MORNING_SLOTS, ...SCHOOL_SLOTS, ...EVENING_SLOTS].map(s => [s.id, s]))
const PERIODES = [[7, 'Laatste 7 dagen'], [30, 'Laatste 30 dagen'], [90, 'Laatste 90 dagen']]

function Kleur({ k }) {
  if (!k) return <span style={{ ...P.chip, background: '#fff', border: '1px dashed #D9D6D0', color: '#A8A59F' }}>leeg</span>
  const c = COLORS[k]
  return <span style={{ ...P.chip, background: c?.bg ?? '#eee', color: c?.text ?? '#333' }}>{c?.label ?? k}</span>
}

export default function Wijzigingen() {
  const { user, herlaadRollen } = useAuth()
  const navigate = useNavigate()
  const [dagen, setDagen] = useState(7)
  const [rijen, setRijen] = useState(null)
  const [leerlingen, setLeerlingen] = useState({})
  const [zoek, setZoek] = useState('')
  const [gezien] = useState(() => user?.wijzigingen_gezien ?? null)

  useEffect(() => {
    const vanaf = addDays(new Date(), -dagen).toISOString()
    Promise.all([
      supabase.from('wijzigingen').select('*').gte('created_at', vanaf).order('created_at', { ascending: false }).limit(2000),
      supabase.from('students').select('id, name, klass, year, onderwijssoort'),
    ]).then(([w, s]) => {
      setRijen(w.data ?? [])
      setLeerlingen(Object.fromEntries((s.data ?? []).map(x => [x.id, x])))
    })
  }, [dagen])

  // Bij openen: alles als gelezen markeren (de markering blijft zichtbaar tot de volgende keer)
  useEffect(() => {
    supabase.rpc('wijzigingen_gezien').then(() => herlaadRollen())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Opeenvolgende uren van dezelfde wijziging (zelfde leerling, dag, door, van→naar, binnen een minuut) samenvoegen
  const groepen = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    const out = []
    for (const r of rijen ?? []) {
      const s = leerlingen[r.student_id]
      if (q && !(s?.name ?? '').toLowerCase().includes(q) && !(r.door_naam ?? '').toLowerCase().includes(q)) continue
      const vorige = out.at(-1)
      if (vorige && vorige.student_id === r.student_id && vorige.date === r.date && vorige.door === r.door
        && vorige.van_kleur === r.van_kleur && vorige.naar_kleur === r.naar_kleur
        && Math.abs(new Date(vorige.created_at) - new Date(r.created_at)) < 60e3) {
        vorige.slots.push(r.slot_id)
      } else out.push({ ...r, slots: [r.slot_id] })
    }
    return out
  }, [rijen, leerlingen, zoek])

  const nieuw = (r) => !gezien || r.created_at > gezien
  const aantalNieuw = groepen.filter(nieuw).length

  return (
    <div style={P.page}>
      <AppBar product="plan_it" backTo="/" />
      <div style={P.inhoud}>
        <div style={P.kopRij}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={P.titel}>Wijzigingen in de planning</h1>
            <p style={P.sub}>{aantalNieuw > 0 ? `${aantalNieuw} nieuw sinds je laatste bezoek` : 'Niets nieuws sinds je laatste bezoek'}</p>
          </div>
          <input style={P.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek leerling of medewerker…" />
          <select style={P.input} value={dagen} onChange={e => setDagen(Number(e.target.value))}>
            {PERIODES.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
          </select>
        </div>
        <div style={P.kaart}>
          {rijen === null && <p style={P.leeg}>Laden…</p>}
          {rijen && groepen.length === 0 && <p style={P.leeg}>Geen wijzigingen in deze periode.</p>}
          {groepen.length > 0 && (
            <table style={P.tabel}>
              <thead>
                <tr>
                  <th style={P.th}>Wanneer</th><th style={P.th}>Leerling</th><th style={P.th}>Dag en uur</th>
                  <th style={P.th}>Wijziging</th><th style={P.th}>Door</th>
                </tr>
              </thead>
              <tbody>
                {groepen.map(r => {
                  const s = leerlingen[r.student_id]
                  const uren = r.slots.map(id => SLOTS[id]?.label || id).reverse().join(', ')
                  return (
                    <tr key={r.id} style={nieuw(r) ? { background: '#FFFBEB' } : undefined}>
                      <td style={{ ...P.td, whiteSpace: 'nowrap', color: '#77756F' }}>
                        {nieuw(r) && <b style={{ color: '#C2410C', marginRight: 6 }}>●</b>}
                        {new Date(r.created_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td style={P.td}>
                        <button type="button" onClick={() => navigate(`/week?leerling=${r.student_id}&datum=${r.date}`)}
                          style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 600, cursor: 'pointer', color: '#1E1F22', textAlign: 'left' }}>
                          {s?.name ?? 'Leerling'}
                        </button>
                        {klasTekst(s) && <div style={P.klein}>{klasTekst(s)}</div>}
                      </td>
                      <td style={P.td}>
                        {new Date(`${r.date}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })}
                        <div style={P.klein}>{uren}</div>
                      </td>
                      <td style={P.td}><Kleur k={r.van_kleur} /> → <Kleur k={r.naar_kleur} /></td>
                      <td style={{ ...P.td, color: '#77756F' }}>{r.door_naam ?? ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}

