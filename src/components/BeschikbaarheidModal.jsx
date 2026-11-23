import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { SCHOOL_SLOTS, DAYS } from '../lib/slots'
import Icoon from './Icoon'

/**
 * Beschikbaarheid van een docent: een vast weekrooster (ma–vr, uur 1–10).
 * Per uur kiest de docent één van twee knoppen, of niets:
 *   - Beschikbaar   → met een lokaal
 *   - Geeft les aan → met een klas of klassen (combiklassen: "4H1, 4H2")
 * Daarnaast de vakken die hij geeft: leerlingen met zo'n vak zien zijn uren
 * als bolletjes in hun weekplanning (functie docenten_voor_leerling).
 *
 * Een docent bewerkt zijn eigen rooster; de Plan-it-beheerder en de superadmin
 * kiezen bovenaan een docent van de school.
 */

const LESUREN = SCHOOL_SLOTS.filter(s => s.kind === 'lesson')
const sleutel = (dag, slot) => `${dag}|${slot}`

export default function BeschikbaarheidModal({ schoolId, onClose }) {
  const { user, userRole } = useAuth()
  // Beheerder en superadmin kiezen een docent; ieder ander vult het eigen rooster in
  const isDocent = !['admin', 'superadmin'].includes(userRole?.role)

  const [docenten, setDocenten]   = useState([])        // voor beheerder/superadmin
  const [docentId, setDocentId]   = useState(isDocent ? user?.id : null)
  const [schoolVakken, setSchoolVakken] = useState([])
  const [vakken, setVakken]       = useState([])
  const [rooster, setRooster]     = useState({})        // "dag|slot" → { status, lokaal, klassen }
  const [laden, setLaden]         = useState(false)
  const [bezig, setBezig]         = useState(false)
  const [fout, setFout]           = useState(null)

  // Vakken van de school en (voor de beheerder) de docenten
  useEffect(() => {
    if (!schoolId) return
    supabase.from('school_subjects').select('code').eq('school_id', schoolId).eq('enabled', true).order('code')
      .then(({ data }) => setSchoolVakken((data ?? []).map(r => r.code)))
    if (!isDocent) {
      // Iedereen met het recht "Eigen lesrooster en beschikbaarheid invullen"
      Promise.all([
        supabase.rpc('beheer_functie_leden', { p_school: schoolId }),
        supabase.from('functies').select('id, rechten').eq('school_id', schoolId),
      ]).then(([{ data, error }, { data: functies }]) => {
        if (error) { setFout(error.message); return }
        const metRecht = new Set((functies ?? []).filter(f => f.rechten.includes('beschikbaarheid')).map(f => f.id))
        const lijst = (data ?? []).filter(r => r.role !== 'ouder' && metRecht.has(r.functie_id))
        setDocenten(lijst)
        if (lijst.length && !docentId) setDocentId(lijst[0].user_id)
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId])

  // Rooster en vakken van de gekozen docent
  useEffect(() => {
    if (!schoolId || !docentId) return
    setLaden(true); setFout(null)
    Promise.all([
      supabase.from('docent_rooster').select('day_of_week, slot_id, status, lokaal, klassen')
        .eq('school_id', schoolId).eq('user_id', docentId),
      supabase.from('docent_vakken').select('vakken')
        .eq('school_id', schoolId).eq('user_id', docentId).maybeSingle(),
    ]).then(([r, v]) => {
      if (r.error || v.error) setFout((r.error ?? v.error).message)
      const map = {}
      ;(r.data ?? []).forEach(x => {
        map[sleutel(x.day_of_week, x.slot_id)] = { status: x.status, lokaal: x.lokaal ?? '', klassen: x.klassen ?? '' }
      })
      setRooster(map)
      // Nog geen vakken opgeslagen: begin met het vak uit de uitnodiging
      const uitUitnodiging = (isDocent ? userRole?.subject : docenten.find(d => d.user_id === docentId)?.subject) ?? ''
      setVakken(v.data?.vakken ?? uitUitnodiging.split(/[,\s]+/).map(s => s.trim()).filter(Boolean))
      setLaden(false)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, docentId])

  const kies = (dag, slot, status) => setRooster(prev => {
    const k = sleutel(dag, slot)
    const huidig = prev[k]
    const next = { ...prev }
    if (huidig?.status === status) delete next[k]              // nogmaals klikken = uit
    else next[k] = { status, lokaal: huidig?.lokaal ?? '', klassen: huidig?.klassen ?? '' }
    return next
  })

  const tekst = (dag, slot, veld, waarde) => setRooster(prev => ({
    ...prev, [sleutel(dag, slot)]: { ...prev[sleutel(dag, slot)], [veld]: waarde },
  }))

  const wisselVak = (code) => setVakken(prev => prev.includes(code) ? prev.filter(v => v !== code) : [...prev, code])

  async function opslaan() {
    if (!docentId) return
    setBezig(true); setFout(null)
    const rijen = Object.entries(rooster).map(([k, r]) => {
      const [dag, slot] = k.split('|')
      return {
        school_id: schoolId, user_id: docentId, day_of_week: Number(dag), slot_id: slot,
        status: r.status,
        lokaal: r.status === 'beschikbaar' ? (r.lokaal.trim() || null) : null,
        klassen: r.status === 'les' ? (r.klassen.trim() || null) : null,
      }
    })
    const weg = await supabase.from('docent_rooster').delete().eq('school_id', schoolId).eq('user_id', docentId)
    const erin = rijen.length ? await supabase.from('docent_rooster').insert(rijen) : { error: null }
    const vak = await supabase.from('docent_vakken')
      .upsert({ school_id: schoolId, user_id: docentId, vakken, updated_at: new Date().toISOString() })
    setBezig(false)
    const err = weg.error ?? erin.error ?? vak.error
    if (err) { setFout(`Opslaan is mislukt: ${err.message}`); return }
    onClose()
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.kop}>
          <div>
            <div style={S.titel}><Icoon naam="klok" /> Beschikbaarheid</div>
            <div style={S.sub}>
              Geef per uur aan of je beschikbaar bent of les geeft. Leerlingen met jouw vak
              zien dit als bolletje in hun weekplanning.
            </div>
          </div>
          <button style={S.sluit} onClick={onClose} disabled={bezig} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        <div style={S.body}>
          {!isDocent && (
            <div style={S.rij}>
              <span style={S.rijLabel}>Docent</span>
              {docenten.length === 0 ? (
                <span style={S.dim}>Nog geen docenten bij deze school.</span>
              ) : (
                <select style={S.select} value={docentId ?? ''} onChange={e => setDocentId(e.target.value)}>
                  {docenten.map(d => (
                    <option key={d.user_id} value={d.user_id}>{d.naam || d.email}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          {docentId && (
            <>
              <div style={S.rij}>
                <span style={S.rijLabel}>Vakken</span>
                <div style={S.chips}>
                  {(schoolVakken.length ? schoolVakken : vakken).map(code => (
                    <button key={code} type="button" onClick={() => wisselVak(code)}
                      style={{ ...S.chip, ...(vakken.includes(code) ? S.chipAan : {}) }}>
                      {code}
                    </button>
                  ))}
                </div>
              </div>

              {laden ? <p style={S.dim}>Laden…</p> : (
                <div style={S.tabelWrap}>
                  <table style={S.tabel}>
                    <thead>
                      <tr>
                        <th style={S.hoek} />
                        {DAYS.map(d => <th key={d.key} style={S.dagKop}>{d.fullLabel}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {LESUREN.map(slot => (
                        <tr key={slot.id}>
                          <td style={S.uurLabel}>
                            <div style={{ fontWeight: 700 }}>{slot.label}</div>
                            <div style={S.uurTijd}>{slot.time}</div>
                          </td>
                          {DAYS.map((d, dag) => {
                            const r = rooster[sleutel(dag, slot.id)]
                            return (
                              <td key={d.key} style={{ ...S.cel, ...(r ? (r.status === 'les' ? S.celLes : S.celVrij) : {}) }}>
                                <div style={S.knoppen}>
                                  <button type="button" onClick={() => kies(dag, slot.id, 'beschikbaar')}
                                    style={{ ...S.knop, ...(r?.status === 'beschikbaar' ? S.knopVrij : {}) }}>
                                    Beschikbaar
                                  </button>
                                  <button type="button" onClick={() => kies(dag, slot.id, 'les')}
                                    style={{ ...S.knop, ...(r?.status === 'les' ? S.knopLes : {}) }}>
                                    Geeft les aan
                                  </button>
                                </div>
                                {r?.status === 'beschikbaar' && (
                                  <input style={S.invoer} placeholder="in lokaal…" value={r.lokaal}
                                    onChange={e => tekst(dag, slot.id, 'lokaal', e.target.value)} maxLength={40} />
                                )}
                                {r?.status === 'les' && (
                                  <input style={S.invoer} placeholder="klas(sen), bijv. 4H1, 4H2" value={r.klassen}
                                    onChange={e => tekst(dag, slot.id, 'klassen', e.target.value)} maxLength={120} />
                                )}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          {fout && <p style={S.fout}>{fout}</p>}
        </div>

        <div style={S.voet}>
          <button style={S.annuleer} onClick={onClose} disabled={bezig}>Annuleren</button>
          <button style={S.opslaan} onClick={opslaan} disabled={bezig || !docentId || laden}>
            {bezig ? 'Opslaan…' : 'Opslaan'}
          </button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 100, backgroundColor: 'rgba(0,0,0,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 1080,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  kop: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12,
    padding: '18px 22px 12px', borderBottom: '1px solid #EDEBE7',
  },
  titel: { fontSize: 18, fontWeight: 800, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 4, maxWidth: 640 },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  body: { padding: '14px 22px', overflow: 'auto' },
  rij: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' },
  rijLabel: { fontSize: 12, fontWeight: 700, color: '#666', width: 60 },
  select: {
    padding: '7px 10px', border: '1.5px solid #E7E4DE', borderRadius: 8,
    fontSize: 14, fontFamily: 'inherit', backgroundColor: '#fff',
  },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chip: {
    padding: '4px 10px', borderRadius: 100, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 12, fontWeight: 700, color: '#666', cursor: 'pointer', fontFamily: 'inherit',
  },
  chipAan: { borderColor: '#2D82B5', background: '#E5EFF6', color: '#2D82B5' },
  dim: { fontSize: 13, color: '#A8A59F' },
  tabelWrap: { overflowX: 'auto' },
  tabel: { borderCollapse: 'separate', borderSpacing: 0, width: '100%', tableLayout: 'fixed', minWidth: 820 },
  hoek: { width: 76 },
  dagKop: {
    padding: '8px 4px', fontSize: 12, fontWeight: 700, color: '#1E1F22',
    textTransform: 'uppercase', letterSpacing: '0.05em', background: '#F1EFEB',
    borderRight: '1px solid #E7E4DE',
  },
  uurLabel: {
    padding: '6px 8px', fontSize: 12, color: '#333', background: '#F7F6F3',
    borderBottom: '1px solid #EDEBE7', verticalAlign: 'top',
  },
  uurTijd: { fontSize: 10, color: '#A8A59F' },
  cel: {
    padding: 5, borderBottom: '1px solid #EDEBE7', borderRight: '1px solid #EDEBE7',
    verticalAlign: 'top',
  },
  celVrij: { background: '#F2FAF5' },
  celLes: { background: '#F3F1FB' },
  knoppen: { display: 'flex', gap: 4 },
  knop: {
    flex: 1, padding: '4px 2px', borderRadius: 6, border: '1px solid #E7E4DE', background: '#fff',
    fontSize: 10.5, fontWeight: 600, color: '#777', cursor: 'pointer', fontFamily: 'inherit',
    whiteSpace: 'nowrap',
  },
  knopVrij: { borderColor: '#28A745', background: '#E6F6EC', color: '#1A7A3A' },
  knopLes:  { borderColor: '#6F42C1', background: '#EEE8FA', color: '#5A32A3' },
  invoer: {
    marginTop: 4, width: '100%', boxSizing: 'border-box', padding: '4px 6px',
    border: '1px solid #E7E4DE', borderRadius: 6, fontSize: 11.5, fontFamily: 'inherit', outline: 'none',
  },
  fout: { color: '#C0392B', fontSize: 13, marginTop: 10 },
  voet: {
    display: 'flex', justifyContent: 'flex-end', gap: 8,
    padding: '12px 22px 16px', borderTop: '1px solid #EDEBE7',
  },
  annuleer: {
    padding: '8px 16px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
    fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  opslaan: {
    padding: '8px 20px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
