import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useSchoolYear } from '../contexts/SchoolYearContext'
import { datumKort } from '../lib/verlof'
import { ruimToetsenlijstOp } from '../lib/toets'
import { leerjaarVan, vakkenVan, volgtVak, ptaDetails } from '../lib/pta'
import Icoon from './Icoon'
import ToetsPlannen from './ToetsPlannen'

/**
 * PTA-overzicht van één leerling (Leerlingen → knop PTA-overzicht).
 * De toetsen uit het PTA van het leerjaar van de leerling (bijvoorbeeld H5),
 * alleen voor de vakken die de leerling volgt, met per toets:
 *   gepland   via Toets plannen gekoppeld, datum vandaag of later
 *   gemaakt   gekoppeld, datum voorbij
 *   open      nog niet gepland
 * Toetsen die volgens het PTA in een eerder schooljaar vallen, staan apart. Daarvan
 * vink je per leerling aan of hij vorig jaar gemaakt is, of dat hij nog gepland
 * moet worden (tabel pta_status); dan telt hij mee als open.
 */
const vandaag = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

const STATUS = {
  open:     { label: 'Open',          kleur: { background: '#FFF7ED', color: '#9A3412', border: '1px solid #FED7AA' } },
  gepland:  { label: 'Gepland',       kleur: { background: '#E5EFF6', color: '#1F4E6B', border: '1px solid #BFDBEE' } },
  gemaakt:  { label: 'Gemaakt',       kleur: { background: '#D1FAE5', color: '#065F46', border: '1px solid #A7F3D0' } },

}

// inline: op de pagina (Toetsen → PTA-toetsen met een leerling gekozen) in plaats van als venster
export default function PtaOverzicht({ student, leerlingen, onClose, inline = false }) {
  const { heeftRecht } = useAuth()
  const { alleenBekijken } = useSchoolYear()
  const magPlannen = heeftRecht('planner_bewerken') && !alleenBekijken
  const leerjaar = leerjaarVan(student)
  const [pta, setPta]         = useState(null)
  const [rijen, setRijen]     = useState([])     // toetsen_import van deze leerling
  const [keuzes, setKeuzes]   = useState(new Map()) // pta_toets_id → 'gemaakt' | 'plannen' (toetsen uit vorig jaar)
  const [bezigId, setBezigId] = useState(null)
  const [fout, setFout]       = useState(null)
  const [filter, setFilter]   = useState('alle')
  const [ookVorig, setOokVorig] = useState(false)
  const [plannen, setPlannen] = useState(null)  // PTA-toets om te plannen
  const [n, setN]             = useState(0)

  useEffect(() => {
    if (!leerjaar) { setPta([]); return }
    Promise.all([
      supabase.from('pta_toetsen').select('*').eq('leerjaar', leerjaar).order('volgorde'),
      supabase.from('toetsen_import').select('*').eq('student_id', student.id).neq('status', 'verwijderd'),
      supabase.from('pta_status').select('pta_toets_id, status').eq('student_id', student.id),
    ]).then(async ([p, t, k]) => {
      // Geplande toetsen die niet meer in de planner staan, tellen niet als gepland
      const gepland = (t.data ?? []).filter(r => r.pta_toets_id && r.status === 'gepland')
      const weg = new Set(await ruimToetsenlijstOp(student.id, gepland.map(r => r.gepland_datum)))
      setPta(p.data ?? []); setRijen((t.data ?? []).filter(r => !weg.has(r.id)))
      setKeuzes(new Map((k.data ?? []).map(r => [r.pta_toets_id, r.status])))
    })
  }, [leerjaar, student.id, n])

  useEffect(() => {
    if (inline) return
    const esc = (e) => { if (e.key === 'Escape' && !plannen) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [plannen, onClose, inline])

  // Per PTA-toets van een vak dat de leerling volgt: de status
  const toetsen = useMemo(() => {
    const v = vandaag()
    const perPta = new Map()
    for (const r of rijen) if (r.pta_toets_id) (perPta.get(r.pta_toets_id) ?? perPta.set(r.pta_toets_id, []).get(r.pta_toets_id)).push(r)
    return (pta ?? []).filter(t => volgtVak(student, t.vak)).map(t => {
      const gekoppeld = (perPta.get(t.id) ?? []).map(r => ({ ...r, dag: r.gepland_datum ?? r.datum })).sort((a, b) => String(b.dag).localeCompare(String(a.dag)))[0]
      const keuze = t.dit_jaar ? null : keuzes.get(t.id) ?? null
      const status = gekoppeld ? (gekoppeld.dag && gekoppeld.dag < v ? 'gemaakt' : 'gepland')
        : t.dit_jaar || keuze === 'plannen' ? 'open'
        : keuze === 'gemaakt' ? 'gemaakt'
        : 'onbekend'                                   // vorig jaar, nog niet aangegeven
      // Uit vorig jaar en (nog) niet hier gepland: alleen tonen met het vinkje, behalve "nog plannen"
      const vorig = !t.dit_jaar && !gekoppeld && keuze !== 'plannen'
      return { t, status, rij: gekoppeld ?? null, keuze, vorig }
    })
  }, [pta, rijen, student, keuzes])

  const basis = toetsen.filter(x => ookVorig || !x.vorig)
  const tellen = useMemo(() => {
    const c = { open: 0, gepland: 0, gemaakt: 0, onbekend: 0 }
    basis.forEach(x => { c[x.status]++ })
    return c
  }, [basis])
  const aantalVorig = toetsen.filter(x => x.vorig).length
  const vorigOnbekend = toetsen.filter(x => x.status === 'onbekend').length

  const zichtbaar = basis.filter(x => filter === 'alle' || x.status === filter)

  // Toets uit vorig jaar: gemaakt, nog plannen, of terug naar niet aangegeven (null)
  async function kies(t, status) {
    setBezigId(t.id); setFout(null)
    const { error } = status
      ? await supabase.from('pta_status').upsert({ student_id: student.id, pta_toets_id: t.id, status }, { onConflict: 'student_id,pta_toets_id' })
      : await supabase.from('pta_status').delete().eq('student_id', student.id).eq('pta_toets_id', t.id)
    setBezigId(null)
    if (error) { setFout(error.message); return }
    setKeuzes(m => { const n = new Map(m); status ? n.set(t.id, status) : n.delete(t.id); return n })
  }
  const perVak = useMemo(() => {
    const m = new Map()
    zichtbaar.forEach(x => { const k = x.t.vak_naam || x.t.vak; if (!m.has(k)) m.set(k, []); m.get(k).push(x) })
    return [...m.entries()]
  }, [zichtbaar])

  // Vakken van de leerling die niet in het PTA staan (andere afkorting?)
  const nietInPta = useMemo(() => !pta?.length ? [] : vakkenVan(student).filter(v => !pta.some(t => String(t.vak).toLowerCase() === String(v).toLowerCase())), [pta, student])

  return (
    <div style={inline ? undefined : S.overlay} onClick={() => !inline && !plannen && onClose()}>
      <div style={inline ? S.opPagina : S.venster} onClick={e => e.stopPropagation()} role={inline ? 'region' : 'dialog'} aria-label={`PTA-overzicht ${student.name}`}>
        <div style={S.kop}>
          <div style={{ minWidth: 0 }}>
            <h2 style={S.titel}>PTA-overzicht · {student.name}</h2>
            <div style={S.sub}>{leerjaar ? `PTA ${leerjaar}` : 'Leerjaar onbekend'} · {vakkenVan(student).length} vakken</div>
          </div>
          {!inline && <button type="button" style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>}
        </div>

        {pta && pta.length > 0 && toetsen.length > 0 && (
          <div style={S.balk}>
            {[['alle', `Alle (${basis.length})`], ['open', `Open (${tellen.open})`], ['gepland', `Gepland (${tellen.gepland})`], ['gemaakt', `Gemaakt (${tellen.gemaakt})`]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k}
                style={{ ...S.filter, ...(filter === k ? S.filterAan : {}) }}>{l}</button>
            ))}
            <span style={{ flex: 1 }} />
            {aantalVorig > 0 && (
              <label style={S.vink}>
                <input type="checkbox" checked={ookVorig} onChange={e => setOokVorig(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
                Toetsen uit vorig schooljaar ({aantalVorig}{vorigOnbekend ? `, ${vorigOnbekend} nog aan te geven` : ''})
              </label>
            )}
          </div>
        )}

        <div style={S.inhoud}>
          {pta === null && <p style={S.leeg}>Laden…</p>}
          {pta && !leerjaar && <p style={S.melding}>Van {student.name} zijn de onderwijssoort en het leerjaar niet bekend. Vul die in bij de leerling, dan zoekt de app het juiste PTA.</p>}
          {pta && leerjaar && pta.length === 0 && <p style={S.melding}>Er zijn nog geen PTA-toetsen voor {leerjaar}. Voeg het PTA toe bij <b>Instellingen → PTA</b> en klik op <b>Toetsen genereren</b>.</p>}
          {pta && pta.length > 0 && toetsen.length === 0 && <p style={S.melding}>In het PTA van {leerjaar} staan geen toetsen voor de vakken van {student.name}. Kloppen de vakken bij de leerling?</p>}
          {nietInPta.length > 0 && <p style={{ ...S.melding, background: '#FFF7ED', color: '#9A3412' }}>Niet in het PTA {leerjaar} gevonden: {nietInPta.join(', ')}. Klopt de vakafkorting (Instellingen → PTA)?</p>}
          {fout && <p style={{ ...S.melding, background: '#FEF2F2', color: '#B91C1C' }}>{fout}</p>}
          {ookVorig && vorigOnbekend > 0 && (
            <p style={{ ...S.melding, background: '#EFF6FB', color: '#1F4E6B' }}>
              Geef bij de toetsen uit vorig schooljaar aan of {student.name} ze al <b>gemaakt</b> heeft, of dat ze nog <b>gepland</b> moeten worden. Die laatste tellen dan mee als open.
            </p>
          )}
          {pta && toetsen.length > 0 && perVak.length === 0 && <p style={S.leeg}>Geen toetsen met dit filter.</p>}

          {perVak.map(([vakNaam, lijst]) => (
            <div key={vakNaam} style={S.vak}>
              <div style={S.vakKop}>
                <span style={{ fontWeight: 700, fontSize: 14.5 }}>{vakNaam}</span>
                <span style={S.code}>{lijst[0].t.vak}</span>
              </div>
              {lijst.map(({ t, status, rij, keuze }) => (
                <div key={t.id} style={S.toets}>
                  <span style={{ fontWeight: 700, width: 48, flexShrink: 0 }}>{t.code}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span title={t.leerstof ?? ''} style={status === 'gemaakt' ? { textDecoration: 'line-through', color: '#77756F' } : undefined}>{t.omschrijving}</span>
                    <span style={{ display: 'block', fontSize: 12, color: '#77756F' }}>{ptaDetails(t)}{t.herkansbaar ? ' · herkansbaar' : ''}</span>
                  </span>
                  {status === 'onbekend' ? (
                    // Toets uit vorig schooljaar: aangeven wat ermee is
                    <span style={S.keuzes} role="group" aria-label={`${t.code}: vorig jaar gemaakt of nog plannen`}>
                      <span style={{ fontSize: 11.5, color: '#77756F', marginRight: 2 }}>vorig jaar:</span>
                      <button type="button" style={S.keuzeGemaakt} disabled={!magPlannen || bezigId === t.id} onClick={() => kies(t, 'gemaakt')}>✓ Gemaakt</button>
                      <button type="button" style={S.keuzePlannen} disabled={!magPlannen || bezigId === t.id} onClick={() => kies(t, 'plannen')}>Nog plannen</button>
                    </span>
                  ) : (
                    <span style={{ ...S.status, ...STATUS[status].kleur }}>
                      {STATUS[status].label}{rij?.dag ? ` · ${datumKort(rij.dag)}` : keuze === 'gemaakt' ? ' · vorig jaar' : ''}{rij?.tijdstip && status === 'gepland' ? ` ${rij.tijdstip}` : ''}
                    </span>
                  )}
                  {status === 'open' && magPlannen && (
                    <button type="button" style={S.plannen} onClick={() => setPlannen(t)}>Plannen</button>
                  )}
                  {keuze && !rij && magPlannen && (
                    <button type="button" style={S.terug} disabled={bezigId === t.id} onClick={() => kies(t, null)}
                      title="Keuze ongedaan maken" aria-label={`Keuze bij ${t.code} ongedaan maken`}>↺</button>
                  )}
                </div>
              ))}
            </div>
          ))}
          {pta && toetsen.length > 0 && (
            <p style={{ ...S.leeg, fontSize: 12.5 }}>
              Gepland en gemaakt tellen de toetsen die aan een PTA-toets zijn gekoppeld: via "Toets plannen", of uit het blokkenschema (Toetsen → Koppel aan PTA). Gemaakt = de datum is voorbij.
            </p>
          )}
        </div>
      </div>

      {plannen && (
        <ToetsPlannen leerlingen={leerlingen} beginLeerling={student.id} ptaToets={plannen}
          onKlaar={() => setN(x => x + 1)} onClose={() => setPlannen(null)} />
      )}
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(30,31,34,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '32px 16px', overflowY: 'auto', zIndex: 200 },
  venster: { background: '#F7F6F3', borderRadius: 16, boxShadow: '0 10px 40px rgba(0,0,0,0.2)', width: 'min(820px, 100%)', margin: 'auto 0', overflow: 'hidden', boxSizing: 'border-box' },
  opPagina: { background: '#F7F6F3', border: '1px solid #E7E4DE', borderRadius: 18, overflow: 'hidden' },
  kop: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '18px 22px 12px', background: '#fff' },
  titel: { fontSize: 19, fontWeight: 700, margin: 0, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 3 },
  sluit: { border: 0, background: 'none', cursor: 'pointer', color: '#77756F', padding: 4 },
  balk: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '10px 22px', background: '#fff', borderBottom: '1.5px solid #E7E4DE' },
  filter: { border: '1.5px solid #E7E4DE', background: '#fff', borderRadius: 999, padding: '5px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', color: '#55534E' },
  filterAan: { background: '#2D82B5', borderColor: '#2D82B5', color: '#fff' },
  vink: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#333' },
  inhoud: { padding: '16px 22px 22px', display: 'flex', flexDirection: 'column', gap: 12 },
  leeg: { margin: 0, fontSize: 14, color: '#77756F' },
  melding: { margin: 0, borderRadius: 10, padding: '10px 14px', fontSize: 13.5, background: '#EDEBE7', color: '#44423D' },
  vak: { background: '#fff', border: '1px solid #E7E4DE', borderRadius: 12, padding: '10px 14px' },
  vakKop: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 },
  code: { fontSize: 11.5, fontWeight: 700, background: '#F1EFEB', color: '#5B5953', borderRadius: 999, padding: '2px 8px' },
  toets: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid #F0EEE9', fontSize: 13.5, flexWrap: 'wrap' },
  status: { fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '3px 10px', whiteSpace: 'nowrap' },
  keuzes: { display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  keuzeGemaakt: { border: '1.5px solid #A7F3D0', background: '#ECFDF5', color: '#065F46', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  keuzePlannen: { border: '1.5px solid #FED7AA', background: '#FFF7ED', color: '#9A3412', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  terug: { border: '1.5px solid #E7E4DE', background: '#fff', color: '#77756F', borderRadius: 999, width: 26, height: 26, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', padding: 0 },
  plannen: { border: '1.5px solid #2D82B5', background: '#fff', color: '#2D82B5', borderRadius: 999, padding: '3px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
}
