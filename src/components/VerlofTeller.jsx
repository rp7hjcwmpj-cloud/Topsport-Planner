import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { klasTekst } from '../lib/leerling'
import ToetsHerplannen from './ToetsHerplannen'
import {
  redenLabel, periodeTekst, toetsenInVerlof, toetsTekst, meldVerlofGewijzigd, VERLOF_OPEN_LIJST, VERLOF_TOON,
} from '../lib/verlof'
import Icoon from './Icoon'
import { leerlingFilter } from '../lib/toegang'

const VERVERS_MS = 60000

/**
 * Teller rechtsboven voor coach, coördinator en beheerder: het aantal
 * verlofaanvragen dat nog iets van hen vraagt. Dat zijn nieuwe aanvragen én
 * goedgekeurde aanvragen waarbij nog een toets herpland moet worden.
 * Het cijfer knippert zolang er iets openstaat; een klik opent de lijst.
 */
export default function VerlofTeller() {
  const { user: gebruiker, userRole, effectiveSchoolId, heeftRecht } = useAuth()
  const magBeoordelen = heeftRecht('verlof_beoordelen')
  const [open, setOpen]       = useState([])
  const [toon, setToon]       = useState(false)
  const [toetsen, setToetsen] = useState({})   // per aanvraag-id: toetsen in de gevraagde uren
  const [opmerking, setOpmerking] = useState({})   // per aanvraag-id
  const [bezig, setBezig]     = useState(null)
  const [fout, setFout]       = useState(null)
  const [herplan, setHerplan] = useState(null)     // aanvraag waarvan de toets wordt herpland
  const [melding, setMelding] = useState(null)

  const laad = useCallback(async () => {
    if (!magBeoordelen || !effectiveSchoolId) return
    // Open aanvragen, en goedgekeurd verlof waarbij nog een toets herpland moet worden
    const kolommen = '*, students(name, onderwijssoort, klass, year)'
    const [{ data: a1 }, { data: a2 }] = await Promise.all([
      supabase.from('verlof_aanvragen').select(kolommen).eq('status', 'aangevraagd').order('created_at'),
      supabase.from('verlof_aanvragen').select(kolommen).eq('status', 'goedgekeurd').eq('toets_herplannen', true).order('created_at'),
    ])
    if (!a1 || !a2) return
    const alle = [...a1, ...a2].sort((x, y) => x.created_at.localeCompare(y.created_at))
    // Een coördinator ziet alleen aanvragen van gekoppelde klassen en leerlingen
    const mag = await leerlingFilter({ role: userRole?.role, userId: gebruiker?.id, schoolId: effectiveSchoolId })
    const data = alle.filter(a => mag({ id: a.student_id, klass: a.students?.klass }))
    setOpen(data)

    // Vóór het beoordelen al laten zien of er in de gevraagde periode een toets staat
    const nieuw = data.filter(a => a.status === 'aangevraagd')
    if (nieuw.length === 0) { setToetsen({}); return }
    const van = nieuw.map(a => a.datum_van).sort()[0]
    const tot = nieuw.map(a => a.datum_tot).sort().at(-1)
    const { data: regels } = await supabase.from('schedule_entries').select('student_id, date, slot_id')
      .in('student_id', [...new Set(nieuw.map(a => a.student_id))])
      .eq('color', 'yellow').gte('date', van).lte('date', tot)
    setToetsen(Object.fromEntries(nieuw.map(a => [a.id, toetsenInVerlof(a, regels ?? [])])))
  }, [magBeoordelen, effectiveSchoolId, userRole?.role, gebruiker?.id])

  useEffect(() => {
    laad()
    const timer = setInterval(laad, VERVERS_MS)
    window.addEventListener('focus', laad)
    return () => { clearInterval(timer); window.removeEventListener('focus', laad) }
  }, [laad])

  // De lijst delen (het dashboard toont hem ook) en op verzoek het venster openen
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(VERLOF_OPEN_LIJST, { detail: open }))
  }, [open])
  useEffect(() => {
    const toonVenster = () => setToon(true)
    window.addEventListener(VERLOF_TOON, toonVenster)
    return () => window.removeEventListener(VERLOF_TOON, toonVenster)
  }, [])

  if (!magBeoordelen || (open.length === 0 && !toon)) return null

  async function beoordeel(a, akkoord) {
    setBezig(a.id); setFout(null)
    const { error } = await supabase.rpc('verlof_beoordelen', {
      p_id: a.id, p_akkoord: akkoord, p_opmerking: opmerking[a.id]?.trim() || null,
    })
    setBezig(null)
    if (error) setFout('Beoordelen is niet gelukt. Probeer het opnieuw.')
    await laad()
    meldVerlofGewijzigd()
  }

  // Een toets is verplaatst. Staan er nog meer toetsen in het verlof, dan
  // blijft het herplanvenster open voor de volgende.
  async function toetsVerplaatst(rij, tekst) {
    setMelding(tekst)
    setHerplan(h => rij.toets_herplannen ? { ...h, ...rij } : null)
    await laad()
    meldVerlofGewijzigd()
  }

  const sluit = () => { setToon(false); setHerplan(null); setMelding(null); setFout(null) }

  const aantal = open.length
  return (
    <>
      <style>{`
        @keyframes verlof-knipper { 0%, 55%, 100% { opacity: 1; transform: scale(1); } 70% { opacity: .15; transform: scale(.9); } 85% { opacity: 1; transform: scale(1.12); } }
        .verlof-cijfer { animation: verlof-knipper 1.6s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .verlof-cijfer { animation: none; } }
      `}</style>
      {aantal > 0 && (
        <button type="button" style={S.knop} onClick={() => setToon(true)}
          title={`${aantal} verlofaanvra${aantal === 1 ? 'ag' : 'gen'} open`}
          aria-label={`${aantal} verlofaanvra${aantal === 1 ? 'ag' : 'gen'} open`}>
          <span aria-hidden="true"><Icoon naam="hand" /></span>
          <span className="verlof-cijfer" style={S.cijfer}>{aantal}</span>
        </button>
      )}

      {toon && (
        <div style={S.overlay} onClick={sluit}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>
            <div style={S.kop}>
              <div style={S.titel}><Icoon naam={herplan ? 'toets' : 'hand'} /> {herplan ? 'Toets herplannen' : 'Verlofaanvragen'}</div>
              <button style={S.sluit} onClick={sluit} aria-label="Sluiten"><Icoon naam="sluit" /></button>
            </div>
            <div style={S.body}>
              {melding && <p style={S.melding} role="status">{melding}</p>}
              {herplan && (
                <ToetsHerplannen key={`${herplan.id}|${melding ?? ''}`} aanvraag={herplan}
                  onVerplaatst={toetsVerplaatst} onTerug={() => setHerplan(null)} />
              )}
              {!herplan && fout && <p style={S.fout}>{fout}</p>}
              {!herplan && aantal === 0 && <p style={S.leeg}>Er staan geen verlofaanvragen meer open.</p>}
              {!herplan && open.map(a => {
                const toets = a.status === 'goedgekeurd'
                return (
                  <div key={a.id} style={{ ...S.kaart, ...(toets ? S.kaartToets : {}) }}>
                    <div style={S.naam}>
                      {a.students?.name ?? 'Leerling'}
                      {a.students && klasTekst(a.students) && <span style={S.klas}> · {klasTekst(a.students)}</span>}
                    </div>
                    <div style={S.regel}>{periodeTekst(a)}</div>
                    <div style={S.regel}><strong>{redenLabel(a.reden)}</strong>{a.toelichting ? ` – ${a.toelichting}` : ''}</div>

                    {toets ? (
                      <>
                        <div style={S.toetsMelding} role="status">
                          Verlofaanvraag is goedgekeurd{a.beoordeeld_door_naam ? ` door ${a.beoordeeld_door_naam}` : ''},
                          maar er moet een toets herpland worden.
                        </div>
                        <div style={S.knoppen}>
                          <button style={S.akkoord} onClick={() => { setMelding(null); setHerplan(a) }}>
                            Toets herplannen
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        {toetsen[a.id]?.length > 0 && (
                          <div style={S.toetsWaarschuwing} role="alert">
                            <strong>Pas op: in deze periode van de verlofaanvraag is een toets gepland.</strong>
                            <div>{toetsen[a.id].map(toetsTekst).join(' · ')}</div>
                            <div>Na goedkeuren moet de toets nog herpland worden.</div>
                          </div>
                        )}
                        <input style={S.input} maxLength={300} placeholder="Opmerking voor de leerling (optioneel)"
                          value={opmerking[a.id] ?? ''} onChange={e => setOpmerking(p => ({ ...p, [a.id]: e.target.value }))} />
                        <div style={S.knoppen}>
                          <button style={S.afwijzen} disabled={bezig === a.id} onClick={() => beoordeel(a, false)}>Afwijzen</button>
                          <button style={S.akkoord} disabled={bezig === a.id} onClick={() => beoordeel(a, true)}>Goedkeuren</button>
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const S = {
  knop: {
    display: 'flex', alignItems: 'center', gap: 6, height: 38, padding: '0 10px 0 9px',
    background: '#fff', border: '1.5px solid #D9D6D0', borderRadius: 10,
    fontSize: 17, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
  },
  cijfer: {
    minWidth: 22, height: 22, padding: '0 6px', boxSizing: 'border-box', borderRadius: 100,
    background: '#D92D20', color: '#fff', fontSize: 13, fontWeight: 800,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  },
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
  kop: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 22px 12px', borderBottom: '1px solid #EDEBE7' },
  titel: { fontSize: 18, fontWeight: 800, color: '#1E1F22' },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  body: { padding: '14px 22px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
  melding: { color: '#065F46', background: '#D1FAE5', borderRadius: 8, padding: '8px 10px', fontSize: 13, fontWeight: 700, margin: 0 },
  leeg: { color: '#77756F', fontSize: 14, margin: 0 },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  kaart: { border: '1.5px solid #E7E4DE', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 },
  kaartToets: { borderColor: '#FFC107', background: '#FFFBEB' },
  naam: { fontSize: 15, fontWeight: 800, color: '#1E1F22' },
  klas: { fontWeight: 600, color: '#77756F', fontSize: 13 },
  regel: { fontSize: 13.5, color: '#444' },
  toetsWaarschuwing: {
    marginTop: 4, background: '#FFF7E0', border: '1.5px solid #FFC107', borderRadius: 8, padding: '8px 10px',
    fontSize: 13, color: '#6B4E00', display: 'flex', flexDirection: 'column', gap: 2,
  },
  toetsMelding: { fontSize: 13, fontWeight: 700, color: '#92400E', marginTop: 4 },
  input: {
    marginTop: 4, padding: '7px 10px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 13.5,
    fontFamily: 'inherit', outline: 'none', width: '100%', boxSizing: 'border-box',
  },
  knoppen: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 },
  afwijzen: {
    padding: '7px 14px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff', color: '#C0392B',
    fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  akkoord: {
    padding: '7px 16px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
