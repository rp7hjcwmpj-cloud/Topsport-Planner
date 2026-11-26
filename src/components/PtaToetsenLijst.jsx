import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { P } from '../lib/pagina'
import { leerjaarVan, volgtVak, ptaDetails, geplandPerPtaToets } from '../lib/pta'

/**
 * Toetsen → PTA-toetsen: de toetsen uit de PTA's (Instellingen → PTA's →
 * Toetsen genereren), per leerjaar en vak, met hoeveel leerlingen ze al
 * gepland hebben. "Plannen" opent Toets plannen met de toets ingevuld.
 */
export default function PtaToetsenLijst({ leerlingen, toetsen, onPlan, alleenBekijken }) {
  const [ptaToetsen, setPtaToetsen] = useState(null)
  const [leerjaar, setLeerjaar] = useState('')
  const [vak, setVak] = useState('')
  const [alleenDitJaar, setAlleenDitJaar] = useState(true)
  const [alleenOpen, setAlleenOpen] = useState(false)

  useEffect(() => {
    supabase.from('pta_toetsen').select('*').order('volgorde')
      .then(({ data }) => {
        setPtaToetsen(data ?? [])
        setLeerjaar(lj => lj || ([...new Set((data ?? []).map(t => t.leerjaar))].sort()[0] ?? ''))
      })
  }, [])

  const leerjaren = useMemo(() => [...new Set((ptaToetsen ?? []).map(t => t.leerjaar))].sort(), [ptaToetsen])
  const gepland = useMemo(() => geplandPerPtaToets(toetsen), [toetsen])
  const llnVanLeerjaar = useMemo(() => leerlingen.filter(s => leerjaarVan(s) === leerjaar), [leerlingen, leerjaar])

  const rijen = useMemo(() => (ptaToetsen ?? [])
    .filter(t => t.leerjaar === leerjaar && (!alleenDitJaar || t.dit_jaar) && (!vak || t.vak === vak))
    .map(t => {
      const doelgroep = llnVanLeerjaar.filter(s => volgtVak(s, t.vak))
      const klaar = doelgroep.filter(s => gepland.get(t.id)?.has(s.id)).length
      return { t, totaal: doelgroep.length, klaar }
    })
    .filter(r => !alleenOpen || r.klaar < r.totaal),
  [ptaToetsen, leerjaar, alleenDitJaar, vak, llnVanLeerjaar, gepland, alleenOpen])

  const vakken = useMemo(() => [...new Set((ptaToetsen ?? []).filter(t => t.leerjaar === leerjaar).map(t => t.vak))], [ptaToetsen, leerjaar])
  const perVak = useMemo(() => {
    const m = new Map()
    rijen.forEach(r => { const k = r.t.vak_naam || r.t.vak; if (!m.has(k)) m.set(k, []); m.get(k).push(r) })
    return [...m.entries()]
  }, [rijen])

  if (ptaToetsen === null) return <p style={P.leeg}>Laden…</p>
  if (!ptaToetsen.length) {
    return (
      <div style={P.kaart}>
        <p style={P.leeg}>Nog geen PTA-toetsen. Voeg bij <b>Instellingen → School → PTA's</b> het PTA toe en klik op <b>Toetsen genereren</b>.</p>
      </div>
    )
  }

  return (
    <>
      <div style={P.kopRij}>
        <select style={P.input} value={leerjaar} onChange={e => { setLeerjaar(e.target.value); setVak('') }} aria-label="Leerjaar">
          {leerjaren.map(l => <option key={l} value={l}>{l}</option>)}
        </select>
        <select style={P.input} value={vak} onChange={e => setVak(e.target.value)} aria-label="Vak">
          <option value="">Alle vakken</option>
          {vakken.map(v => <option key={v} value={v}>{v}</option>)}
        </select>
        <label style={S.vink}><input type="checkbox" checked={alleenDitJaar} onChange={e => setAlleenDitJaar(e.target.checked)} style={{ accentColor: '#2D82B5' }} /> Alleen dit schooljaar</label>
        <label style={S.vink}><input type="checkbox" checked={alleenOpen} onChange={e => setAlleenOpen(e.target.checked)} style={{ accentColor: '#2D82B5' }} /> Alleen nog niet (helemaal) gepland</label>
        <span style={{ flex: 1 }} />
        <span style={P.klein}>{llnVanLeerjaar.length} leerling{llnVanLeerjaar.length === 1 ? '' : 'en'} in {leerjaar}</span>
      </div>

      {perVak.length === 0 && <div style={P.kaart}><p style={P.leeg}>Niets gevonden met dit filter.</p></div>}
      {perVak.map(([vakNaam, lijst]) => (
        <div key={vakNaam} style={P.kaart}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
            <h2 style={{ ...P.kaartTitel, margin: 0 }}>{vakNaam}</h2>
            <span style={P.chip}>{lijst[0].t.vak}</span>
          </div>
          <table style={P.tabel}>
            <tbody>
              {lijst.map(({ t, totaal, klaar }) => (
                <tr key={t.id}>
                  <td style={{ ...P.td, fontWeight: 600, width: 60 }}>{t.code}</td>
                  <td style={P.td}>
                    <span title={t.leerstof ?? ''}>{t.omschrijving}</span>
                    <span style={{ display: 'block', fontSize: 12, color: '#77756F' }}>{ptaDetails(t)}{t.herkansbaar ? ' · herkansbaar' : ''}</span>
                  </td>
                  <td style={{ ...P.td, whiteSpace: 'nowrap', width: 130 }}>
                    {totaal === 0
                      ? <span style={P.klein}>geen leerlingen met {t.vak}</span>
                      : <span style={{ ...P.chip, ...(klaar >= totaal ? { background: '#D1FAE5', color: '#065F46' } : klaar ? { background: '#FFF7ED', color: '#9A3412' } : {}) }}>
                          {klaar >= totaal ? '✓ ' : ''}{klaar} van {totaal} gepland
                        </span>}
                  </td>
                  <td style={{ ...P.td, textAlign: 'right', width: 100 }}>
                    <button style={{ ...P.knop, padding: '4px 12px' }} disabled={alleenBekijken} onClick={() => onPlan(t)}>Plannen</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  )
}

const S = {
  vink: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, color: '#333' },
}
