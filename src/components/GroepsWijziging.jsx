import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { COLORS, formatDate } from '../lib/slots'
import { klasTekst } from '../lib/leerling'
import { LESUREN, periodeTekst, meldVerlofGewijzigd } from '../lib/verlof'
import Icoon from './Icoon'
import { useAuth } from '../contexts/AuthContext'
import { leerlingFilter } from '../lib/toegang'

// De statussen die je voor een groep kunt zetten (een toets plan je per leerling)
const STATUSSEN = ['green', 'red', 'blue', 'purple', 'orange', 'rose']

/**
 * Planning van meerdere leerlingen tegelijk wijzigen (Plan-it-dashboard).
 * Kies leerlingen via club en team of zoek ze op naam, kies de periode (van
 * datum en lesuur tot en met datum en lesuur), een status en een opmerking.
 * De planners van die leerlingen worden ingevuld; uren met een toets blijven
 * staan en worden na afloop gemeld.
 */
export default function GroepsWijziging({ schoolId, onClose, onKlaar }) {
  const { user: gebruiker, userRole } = useAuth()
  const vandaag = formatDate(new Date())
  const [leerlingen, setLeerlingen] = useState([])
  const [club, setClub]         = useState('')
  const [team, setTeam]         = useState('')
  const [zoek, setZoek]         = useState('')
  const [gekozen, setGekozen]   = useState(() => new Set())
  const [van, setVan]           = useState(vandaag)
  const [tot, setTot]           = useState(vandaag)
  const [vanafUur, setVanafUur] = useState('')
  const [totUur, setTotUur]     = useState('')
  const [weekend, setWeekend]   = useState(false)
  const [kleur, setKleur]       = useState('purple')
  const [opmerking, setOpmerking] = useState('')
  const [bezig, setBezig]       = useState(false)
  const [fout, setFout]         = useState(null)
  const [resultaat, setResultaat] = useState(null)

  useEffect(() => {
    supabase.from('students').select('id, name, onderwijssoort, klass, year, sport, club, team')
      .eq('school_id', schoolId).order('name')
      .then(async ({ data }) => {
        // Een coördinator kiest alleen uit de gekoppelde klassen en leerlingen
        const mag = await leerlingFilter({ role: userRole?.role, userId: gebruiker?.id, schoolId })
        setLeerlingen((data ?? []).filter(mag))
      })
  }, [schoolId])

  const uniek = (lijst) => [...new Set(lijst.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl', { numeric: true }))
  const clubs = useMemo(() => uniek(leerlingen.map(s => s.club)), [leerlingen])
  const teams = useMemo(() => uniek(leerlingen.filter(s => !club || s.club === club).map(s => s.team)), [leerlingen, club])

  // De lijst volgt de keuze voor club en team en het zoekveld
  const zichtbaar = leerlingen.filter(s =>
    (!club || s.club === club) && (!team || s.team === team)
    && (!zoek || s.name.toLowerCase().includes(zoek.toLowerCase())))
  const allesAan = zichtbaar.length > 0 && zichtbaar.every(s => gekozen.has(s.id))

  const wissel = (id) => setGekozen(g => { const n = new Set(g); n.has(id) ? n.delete(id) : n.add(id); return n })
  const wisselAlles = () => setGekozen(g => {
    const n = new Set(g)
    zichtbaar.forEach(s => allesAan ? n.delete(s.id) : n.add(s.id))
    return n
  })

  const periode = { datum_van: van, datum_tot: tot, vanaf_uur: vanafUur ? Number(vanafUur) : null, tot_uur: totUur ? Number(totUur) : null }
  const urenKloppen = van !== tot || (periode.vanaf_uur ?? 1) <= (periode.tot_uur ?? 10)
  const geldig = gekozen.size > 0 && !!van && !!tot && tot >= van && urenKloppen

  async function pasToe() {
    if (!geldig) return
    setBezig(true); setFout(null)
    const { data, error } = await supabase.rpc('planning_groepswijziging', {
      p_students: [...gekozen], p_van: van, p_tot: tot,
      p_vanaf_uur: periode.vanaf_uur, p_tot_uur: periode.tot_uur,
      p_kleur: kleur, p_opmerking: opmerking.trim() || null, p_weekend: weekend,
    })
    setBezig(false)
    if (error) { setFout(error.message || 'De wijziging is niet gelukt. Probeer het opnieuw.'); return }
    const rij = Array.isArray(data) ? data[0] : data
    const metToets = (rij?.leerlingen_met_toets ?? []).map(id => leerlingen.find(s => s.id === id)?.name).filter(Boolean)
    setResultaat({ aantal: gekozen.size, uren: rij?.ingevuld ?? 0, metToets })
    meldVerlofGewijzigd()
    onKlaar?.()
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.kop}>
          <div>
            <div style={S.titel}><Icoon naam="kalender" /> Planning wijzigen voor meerdere leerlingen</div>
            <div style={S.sub}>Bijvoorbeeld een wedstrijd of toernooi voor een heel team.</div>
          </div>
          <button style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        {resultaat ? (
          <div style={S.body}>
            <p style={S.gelukt}>
              De planning van {resultaat.aantal} leerling{resultaat.aantal === 1 ? '' : 'en'} is aangepast
              ({resultaat.uren} uren ingevuld als {COLORS[kleur].label.toLowerCase()}).
            </p>
            {resultaat.metToets.length > 0 && (
              <div style={S.waarschuwing} role="alert">
                <strong>Let op: bij {resultaat.metToets.length === 1 ? 'deze leerling' : 'deze leerlingen'} staat in deze periode een toets.</strong>
                <div>{resultaat.metToets.join(', ')}</div>
                <div>De toets is blijven staan. Herplan hem in de planner van de leerling.</div>
              </div>
            )}
            <div style={S.voet}><button style={S.toepassen} onClick={onClose}>Sluiten</button></div>
          </div>
        ) : (
          <>
            <div style={S.body}>
              {/* ── Wie ── */}
              <span style={S.label}>Leerlingen</span>
              <div style={S.rij}>
                <select style={S.input} value={club} onChange={e => { setClub(e.target.value); setTeam('') }} aria-label="Club">
                  <option value="">Alle clubs</option>
                  {clubs.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select style={S.input} value={team} onChange={e => setTeam(e.target.value)} aria-label="Team">
                  <option value="">Alle teams</option>
                  {teams.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <input style={S.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek op naam…" aria-label="Zoek leerling" />
              <div style={S.lijstKop}>
                <button type="button" style={S.link} onClick={wisselAlles} disabled={zichtbaar.length === 0}>
                  {allesAan ? 'Deze lijst uitvinken' : `Alle ${zichtbaar.length} in deze lijst aanvinken`}
                </button>
                <span style={S.teller}>{gekozen.size} gekozen</span>
              </div>
              <div style={S.lijst}>
                {zichtbaar.map(s => (
                  <label key={s.id} style={S.regel}>
                    <input type="checkbox" checked={gekozen.has(s.id)} onChange={() => wissel(s.id)} style={{ accentColor: '#2D82B5' }} />
                    <span style={S.naam}>{s.name}</span>
                    <span style={S.meta}>{[klasTekst(s), s.club, s.team].filter(Boolean).join(' · ')}</span>
                  </label>
                ))}
                {zichtbaar.length === 0 && <p style={S.leeg}>Geen leerlingen gevonden.</p>}
              </div>

              {/* ── Wanneer ── */}
              <span style={S.label}>Van</span>
              <div style={S.rij}>
                <input type="date" style={S.input} value={van} aria-label="Van, datum"
                  onChange={e => { setVan(e.target.value); if (tot < e.target.value) setTot(e.target.value) }} />
                <select style={S.input} value={vanafUur} onChange={e => setVanafUur(e.target.value)} aria-label="Van, uur">
                  <option value="">Hele dag</option>
                  {LESUREN.map(u => <option key={u.id} value={u.id.slice(1)}>Vanaf uur {u.id.slice(1)} ({u.time.split('–')[0]})</option>)}
                </select>
              </div>
              <span style={S.label}>Tot en met</span>
              <div style={S.rij}>
                <input type="date" style={S.input} value={tot} min={van} aria-label="Tot en met, datum" onChange={e => setTot(e.target.value)} />
                <select style={S.input} value={totUur} onChange={e => setTotUur(e.target.value)} aria-label="Tot en met, uur">
                  <option value="">Hele dag</option>
                  {LESUREN.map(u => <option key={u.id} value={u.id.slice(1)}>Tot en met uur {u.id.slice(1)} ({u.time.split('–')[1]})</option>)}
                </select>
              </div>
              {!urenKloppen && <p style={S.fout}>Het laatste uur ligt vóór het eerste uur.</p>}
              {van !== tot && (
                <label style={S.vink}>
                  <input type="checkbox" checked={weekend} onChange={e => setWeekend(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
                  Ook zaterdag en zondag invullen
                </label>
              )}

              {/* ── Wat ── */}
              <span style={S.label}>Status</span>
              <div style={S.statussen}>
                {STATUSSEN.map(k => (
                  <button key={k} type="button" onClick={() => setKleur(k)} aria-pressed={kleur === k}
                    style={{ ...S.status, background: COLORS[k].bg, color: COLORS[k].text, borderColor: kleur === k ? COLORS[k].border : 'transparent',
                      ...(kleur === k ? { boxShadow: `0 0 0 2px ${COLORS[k].border}` } : { opacity: 0.75 }) }}>
                    <i style={{ ...S.bol, background: COLORS[k].border }} />{COLORS[k].label}
                  </button>
                ))}
              </div>
              <label style={S.veld}>
                <span style={S.label}>Opmerking (zichtbaar in de planner van de leerling)</span>
                <input style={S.input} value={opmerking} maxLength={200} onChange={e => setOpmerking(e.target.value)}
                  placeholder="Bijvoorbeeld: NK in Arnhem" />
              </label>

              {fout && <p style={S.fout}>{fout}</p>}
            </div>

            <div style={S.voetBalk}>
              <span style={S.samenvatting}>
                {geldig ? `${gekozen.size} leerling${gekozen.size === 1 ? '' : 'en'} · ${periodeTekst(periode)}` : 'Kies leerlingen en een periode.'}
              </span>
              <button style={S.annuleer} onClick={onClose} disabled={bezig}>Annuleren</button>
              <button style={{ ...S.toepassen, ...(geldig ? {} : { opacity: 0.5 }) }} onClick={pasToe} disabled={bezig || !geldig}>
                {bezig ? 'Bezig…' : 'Toepassen'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

const S = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 560,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  kop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '18px 22px 12px', borderBottom: '1px solid #EDEBE7' },
  titel: { fontSize: 17, fontWeight: 800, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 4 },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  body: { padding: '14px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 },
  label: { fontSize: 12, fontWeight: 700, color: '#666', marginTop: 4 },
  rij: { display: 'flex', gap: 10 },
  veld: { display: 'flex', flexDirection: 'column', gap: 4 },
  input: {
    padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', outline: 'none', background: '#fff', width: '100%', boxSizing: 'border-box', minWidth: 0,
  },
  lijstKop: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  link: { border: 'none', background: 'none', padding: 0, color: '#2D82B5', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  teller: { fontSize: 12, fontWeight: 800, color: '#2D82B5', background: '#E5EFF6', border: '1px solid #D6E6F1', borderRadius: 100, padding: '2px 10px' },
  lijst: { border: '1.5px solid #E7E4DE', borderRadius: 10, maxHeight: 190, minHeight: 80, overflowY: 'auto', flexShrink: 0 },
  regel: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderBottom: '1px solid #EDEBE7', cursor: 'pointer', fontSize: 14 },
  naam: { fontWeight: 700, color: '#1E1F22', whiteSpace: 'nowrap' },
  meta: { fontSize: 12, color: '#A8A59F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  leeg: { color: '#A8A59F', fontSize: 13, margin: 0, padding: '10px' },
  vink: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#444', cursor: 'pointer' },
  statussen: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  status: {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 100,
    border: '1.5px solid', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  bol: { width: 9, height: 9, borderRadius: '50%', display: 'inline-block' },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  gelukt: { color: '#065F46', background: '#D1FAE5', borderRadius: 8, padding: '10px 12px', fontSize: 14, fontWeight: 700, margin: 0 },
  waarschuwing: {
    background: '#FFF7E0', border: '1.5px solid #FFC107', borderRadius: 10, padding: '10px 12px',
    fontSize: 13, color: '#6B4E00', display: 'flex', flexDirection: 'column', gap: 3,
  },
  voet: { display: 'flex', justifyContent: 'flex-end', marginTop: 6 },
  voetBalk: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 22px 16px', borderTop: '1px solid #EDEBE7' },
  samenvatting: { flex: 1, minWidth: 0, fontSize: 12.5, color: '#666' },
  annuleer: {
    padding: '8px 16px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
    fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  toepassen: {
    padding: '8px 20px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
