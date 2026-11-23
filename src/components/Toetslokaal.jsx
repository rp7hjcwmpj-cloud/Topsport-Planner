import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { addDays, formatDate } from '../lib/slots'
import { LESUREN, meldVerlofGewijzigd } from '../lib/verlof'
import { leesToetsNotitie } from '../lib/toets'
import { leerlingFilter } from '../lib/toegang'
import { klasTekst } from '../lib/leerling'
import Icoon from './Icoon'
import ToetsModal from './ToetsModal'


const parseDatum = (iso) => { const [j, m, d] = iso.split('-').map(Number); return new Date(j, m - 1, d) }
const datumLang = (iso) => parseDatum(iso).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })

/**
 * Toetslokaal: het overzicht van één dag, lesuur 1 t/m 10, met per uur de
 * leerlingen die een toets hebben en wie er surveilleert.
 *  - Het lokaal heeft een aantal plekken (in te stellen bij Instellingen); per
 *    uur kunnen er niet meer toetsen staan (de database bewaakt dat, ook in
 *    de planner).
 *  - Een coach, docent of coördinator geeft zich per uur op als surveillant.
 *  - Met + plan je hier een toets; dat kan ook in de planner van de leerling.
 */
export default function Toetslokaal({ schoolId, onClose, onGewijzigd }) {
  const { user, userRole, heeftRecht } = useAuth()
  const role = userRole?.role
  // Rechten van de functie (Instellingen → Rollen)
  const magSurveilleren = heeftRecht('toetslokaal')
  const magPlannen      = heeftRecht('planner_bewerken')
  const magInstellen    = heeftRecht('instellingen')   // ook anderen afmelden als surveillant
  const mijnNaam = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Onbekend'

  const [datum, setDatum]       = useState(formatDate(new Date()))
  const [toetsen, setToetsen]   = useState([])       // rijen uit toetslokaal_dag
  const [surv, setSurv]         = useState([])       // { slot_id, user_id, naam }
  const [plekken, setPlekken]   = useState(null)     // null = geen maximum
  const [leerlingen, setLeerlingen]   = useState([]) // leerlingen die ik mag inplannen
  const [kiesVoor, setKiesVoor] = useState(null)     // slot waarvoor een leerling wordt gekozen
  const [zoek, setZoek]         = useState('')
  const [toetsVoor, setToetsVoor] = useState(null)   // { leerling, slot, entry }
  const [tip, setTip]           = useState(null)     // sleutel van de aangewezen leerling
  const [fout, setFout]         = useState(null)

  const laadDag = useCallback(async () => {
    const [{ data: t, error }, { data: s }] = await Promise.all([
      supabase.rpc('toetslokaal_dag', { p_school: schoolId, p_datum: datum }),
      supabase.from('toets_surveillanten').select('slot_id, user_id, naam').eq('school_id', schoolId).eq('datum', datum).order('naam'),
    ])
    if (error) { setFout('Het toetslokaal kon niet worden geladen.'); return }
    setToetsen(t ?? []); setSurv(s ?? [])
  }, [schoolId, datum])
  useEffect(() => { laadDag() }, [laadDag])

  useEffect(() => {
    supabase.from('toetslokaal').select('plekken').eq('school_id', schoolId).maybeSingle()
      .then(({ data }) => setPlekken(data?.plekken ?? null))
    supabase.from('students').select('id, name, onderwijssoort, klass, year, vakken')
      .eq('school_id', schoolId).order('name')
      .then(async ({ data }) => {
        const mag = await leerlingFilter({ role, userId: user?.id, schoolId })
        setLeerlingen((data ?? []).filter(mag))
      })
  }, [schoolId, role, user?.id])

  const perUur = useMemo(() => {
    const map = {}
    toetsen.forEach(t => { (map[t.slot_id] ??= []).push(t) })
    return map
  }, [toetsen])

  async function wisselSurveillant(slotId, ikSta) {
    setFout(null)
    const { error } = ikSta
      ? await supabase.from('toets_surveillanten').delete()
          .eq('school_id', schoolId).eq('datum', datum).eq('slot_id', slotId).eq('user_id', user.id)
      : await supabase.from('toets_surveillanten').insert({ school_id: schoolId, datum, slot_id: slotId, naam: mijnNaam })
    if (error) setFout('Dat is niet gelukt. Probeer het opnieuw.')
    laadDag()
  }

  async function meldAf(slotId, userId) {
    await supabase.from('toets_surveillanten').delete()
      .eq('school_id', schoolId).eq('datum', datum).eq('slot_id', slotId).eq('user_id', userId)
    laadDag()
  }

  // Toets opslaan vanuit het toetsvenster (zelfde opslag als in de planner)
  const gevonden = leerlingen.filter(s => !zoek || s.name.toLowerCase().includes(zoek.toLowerCase())).slice(0, 8)
  const schuif = (dagen) => { setKiesVoor(null); setDatum(d => formatDate(addDays(parseDatum(d), dagen))) }

  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.kop}>
          <div style={S.titel}><Icoon naam="toets" /> Toetslokaal</div>
          <div style={S.datumNav}>
            <button type="button" style={S.pijl} onClick={() => schuif(-1)} aria-label="Dag eerder">‹</button>
            <span style={S.datum}>{datumLang(datum)}</span>
            <button type="button" style={S.pijl} onClick={() => schuif(1)} aria-label="Dag later">›</button>
          </div>
          <button style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        {/* Het aantal plekken stel je in bij Instellingen → School → Toetslokaal */}
        <div style={S.plekkenBalk}>
          <span style={S.label}>Plekken in het toetslokaal:</span>
          <strong style={{ fontSize: 14 }}>{plekken ?? 'geen maximum'}</strong>
          <span style={S.hint}>
            {plekken !== null ? 'Per lesuur kunnen er niet meer toetsen staan. ' : ''}Aan te passen bij Instellingen.
          </span>
        </div>

        <div style={S.body}>
          {fout && <p style={S.fout}>{fout}</p>}

          <div style={S.tabelKop}>
            <span>Uur</span><span>Toetsen</span><span>Surveillant</span>
          </div>
          {LESUREN.map(u => {
            const lijst = perUur[u.id] ?? []
            const vol = plekken !== null && lijst.length >= plekken
            const survUur = surv.filter(s => s.slot_id === u.id)
            const ikSta = survUur.some(s => s.user_id === user?.id)
            return (
              <div key={u.id} style={S.rij}>
                <div style={S.uur}>
                  <strong>{u.id.slice(1)}</strong>
                  <span style={S.tijd}>{u.time}</span>
                  <span style={{ ...S.bezet, ...(vol ? S.bezetVol : {}) }}>
                    {lijst.length}{plekken !== null ? `/${plekken}` : ''}
                  </span>
                </div>

                <div style={S.toetsen}>
                  {lijst.map(t => {
                    const info = leesToetsNotitie(t.note)
                    const sleutel = `${u.id}|${t.student_id}`
                    const eigen = leerlingen.find(s => s.id === t.student_id)
                    return (
                      <span key={sleutel} style={S.chipPlek} onMouseEnter={() => setTip(sleutel)} onMouseLeave={() => setTip(null)}>
                        <button type="button" style={{ ...S.chip, ...(info?.pta ? S.chipPta : {}), ...(magPlannen && eigen ? {} : { cursor: 'default' }) }}
                          onFocus={() => setTip(sleutel)} onBlur={() => setTip(null)}
                          onClick={() => magPlannen && eigen && setToetsVoor({ leerling: eigen, slot: u, entry: { color: 'yellow', note: t.note } })}>
                          {t.naam}{info?.pta && <span style={S.pta}>PTA</span>}
                        </button>
                        {tip === sleutel && (
                          <span style={S.tip} role="tooltip">
                            <strong>{t.naam}{t.klas ? ` · ${t.klas}` : ''}</strong>
                            {info ? (
                              <>
                                <span>Vak: {info.vak}</span>
                                <span>Duur: {info.minuten} minuten</span>
                                <span>Onderwerp: {info.onderwerp || '–'}</span>
                                <span>PTA-toets: {info.pta ? 'ja' : 'nee'}</span>
                              </>
                            ) : <span>{t.note || 'Geen gegevens ingevuld bij deze toets.'}</span>}
                          </span>
                        )}
                      </span>
                    )
                  })}
                  {lijst.length === 0 && <span style={S.leeg}>geen toetsen</span>}
                  {magPlannen && (
                    <button type="button" style={{ ...S.plus, ...(vol ? { opacity: 0.35, cursor: 'not-allowed' } : {}) }} disabled={vol}
                      onClick={() => { setZoek(''); setKiesVoor(k => k === u.id ? null : u.id) }}
                      title={vol ? 'Het toetslokaal is vol op dit uur' : `Toets plannen in ${u.label.toLowerCase()}`}
                      aria-label={`Toets plannen in ${u.label.toLowerCase()}`}>+</button>
                  )}
                  {kiesVoor === u.id && (
                    <div style={S.kiezer}>
                      <input style={S.input} value={zoek} onChange={e => setZoek(e.target.value)} autoFocus
                        placeholder="Zoek de leerling…" aria-label="Zoek leerling" />
                      {gevonden.map(s => {
                        const heeftAl = lijst.some(t => t.student_id === s.id)
                        return (
                          <button key={s.id} type="button" style={{ ...S.kiezerRegel, ...(heeftAl ? { opacity: 0.4, cursor: 'default' } : {}) }} disabled={heeftAl}
                            onClick={() => { setKiesVoor(null); setToetsVoor({ leerling: s, slot: u, entry: null }) }}>
                            <strong>{s.name}</strong>{klasTekst(s) && <span style={S.klein}> · {klasTekst(s)}</span>}
                          </button>
                        )
                      })}
                      {gevonden.length === 0 && <span style={S.leeg}>Geen leerling gevonden.</span>}
                    </div>
                  )}
                </div>

                <div style={S.surv}>
                  {survUur.map(s => (
                    <span key={s.user_id} style={S.survNaam}>
                      {s.naam}
                      {s.user_id !== user?.id && magInstellen && (
                        <button type="button" style={S.weg} onClick={() => meldAf(u.id, s.user_id)}
                          title={`${s.naam} afmelden`} aria-label={`${s.naam} afmelden`}><Icoon naam="sluit" size={11} /></button>
                      )}
                    </span>
                  ))}
                  {magSurveilleren && (
                    <button type="button" style={{ ...S.kleinBtn, ...(ikSta ? S.kleinAan : {}) }} onClick={() => wisselSurveillant(u.id, ikSta)}>
                      {ikSta ? 'Afmelden' : 'Ik surveilleer'}
                    </button>
                  )}
                  {survUur.length === 0 && !magSurveilleren && <span style={S.leeg}>–</span>}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {toetsVoor && (
        <div onClick={e => e.stopPropagation()}>
          <ToetsModal
            leerling={toetsVoor.leerling} schoolId={schoolId} datum={datum}
            slot={toetsVoor.slot}
            onGewijzigd={async () => { await laadDag(); meldVerlofGewijzigd(); onGewijzigd?.() }}
            onClose={() => setToetsVoor(null)}
          />
        </div>
      )}
    </div>
  )
}

const S = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 190, backgroundColor: 'rgba(0,0,0,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 860,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  kop: { display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 12, padding: '16px 22px 12px', borderBottom: '1px solid #EDEBE7' },
  titel: { fontSize: 18, fontWeight: 800, color: '#1E1F22' },
  datumNav: { display: 'flex', alignItems: 'center', gap: 10 },
  datum: { fontSize: 14, fontWeight: 800, color: '#1E1F22', textTransform: 'capitalize', minWidth: 190, textAlign: 'center' },
  pijl: {
    width: 28, height: 28, borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    color: '#2D82B5', fontSize: 18, lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit', padding: '0 0 2px',
  },
  sluit: { justifySelf: 'end', border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  plekkenBalk: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 22px', background: '#F4F8FB', borderBottom: '1px solid #EDEBE7' },
  label: { fontSize: 12.5, fontWeight: 700, color: '#666' },
  plekkenInput: {
    width: 96, padding: '6px 10px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit',
  },
  hint: { fontSize: 12, color: '#A8A59F' },
  body: { padding: '10px 22px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column' },
  fout: { color: '#C0392B', fontSize: 13, margin: '0 0 6px' },
  gelukt: { color: '#065F46', fontSize: 13, fontWeight: 700, margin: '0 0 6px' },
  tabelKop: {
    display: 'grid', gridTemplateColumns: '150px minmax(0, 1fr) 220px', gap: 12, padding: '6px 0',
    fontSize: 11, fontWeight: 800, color: '#A8A59F', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1.5px solid #E7E4DE',
  },
  rij: { display: 'grid', gridTemplateColumns: '150px minmax(0, 1fr) 220px', gap: 12, padding: '8px 0', borderBottom: '1px solid #EDEBE7', alignItems: 'start' },
  uur: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 15 },
  tijd: { fontSize: 11.5, color: '#A8A59F' },
  bezet: { marginLeft: 'auto', fontSize: 11, fontWeight: 800, color: '#856404', background: '#FFF3CD', border: '1px solid #FFC107', borderRadius: 100, padding: '1px 8px' },
  bezetVol: { color: '#fff', background: '#D92D20', borderColor: '#B42318' },
  toetsen: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 0 },
  chipPlek: { position: 'relative', display: 'inline-flex' },
  chip: {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 10px', borderRadius: 100,
    border: '1.5px solid #FFC107', background: '#FFF3CD', color: '#6B4E00', fontSize: 13, fontWeight: 700,
    cursor: 'pointer', fontFamily: 'inherit',
  },
  chipPta: { borderColor: '#2D82B5' },
  pta: { fontSize: 9.5, fontWeight: 800, color: '#fff', background: '#2D82B5', borderRadius: 4, padding: '0 4px' },
  tip: {
    position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 20,
    display: 'flex', flexDirection: 'column', gap: 1, whiteSpace: 'nowrap',
    background: '#1E1F22', color: '#fff', fontSize: 12, borderRadius: 8, padding: '7px 10px',
    boxShadow: '0 6px 18px rgba(0,0,0,0.25)', pointerEvents: 'none',
  },
  leeg: { fontSize: 12.5, color: '#A8A59F' },
  plus: {
    width: 24, height: 24, borderRadius: '50%', border: 'none', flexShrink: 0,
    background: '#2D82B5', color: '#fff',
    fontSize: 16, fontWeight: 700, lineHeight: 1, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  kiezer: { flexBasis: '100%', display: 'flex', flexDirection: 'column', gap: 2, border: '1.5px solid #D6E6F1', borderRadius: 10, padding: 8, background: '#F4F8FB' },
  kiezerRegel: {
    textAlign: 'left', border: 'none', borderBottom: '1px solid #EDEBE7', background: '#fff', padding: '6px 10px',
    fontSize: 13.5, fontFamily: 'inherit', cursor: 'pointer', color: '#1E1F22',
  },
  klein: { fontSize: 12, color: '#77756F', fontWeight: 400 },
  input: {
    padding: '7px 10px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', outline: 'none', background: '#fff', width: '100%', boxSizing: 'border-box', marginBottom: 4,
  },
  surv: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  survNaam: {
    display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, fontWeight: 700, color: '#3B6FB0',
    background: '#EAF1FA', border: '1px solid #C7D9F0', borderRadius: 100, padding: '2px 9px',
  },
  weg: { border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#3B6FB0' },
  kleinBtn: {
    border: '1.5px solid #2D82B5', background: '#fff', color: '#2D82B5', borderRadius: 8, padding: '3px 10px',
    fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  kleinAan: { background: '#2D82B5', color: '#fff' },
}
