import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import { useSchoolYear } from '../contexts/SchoolYearContext'
import { klasTekst } from '../lib/leerling'
import { leesToetsrooster } from '../lib/toetsimport'
import { bewaarToets, toetsNotitie, naarMinuten, naarTijdVeld } from '../lib/toets'
import { datumKort } from '../lib/verlof'
import AppBar from '../components/AppBar'
import ToetsPlannen from '../components/ToetsPlannen'
import PtaToetsenLijst from '../components/PtaToetsenLijst'
import { P } from '../lib/pagina'

// Toetsen: een toetsrooster uit Excel (lijst of blokkenschema) inlezen, per
// leerling koppelen op klas en vak en met één klik in de planner zetten, of één
// toets met de hand plannen voor een of meer leerlingen (ToetsPlannen).

const STANDAARD_MINUTEN = 50

export default function Toetsen() {
  const navigate = useNavigate()
  const { activeYear, alleenBekijken } = useSchoolYear()
  const [leerlingen, setLeerlingen] = useState([])
  const [toetsen, setToetsen] = useState(null)
  const [melding, setMelding] = useState(null)
  const [fout, setFout] = useState(null)
  const [filter, setFilter] = useState('open')
  const [zoek, setZoek] = useState('')
  const [bezig, setBezig] = useState(null)
  const [n, setN] = useState(0)
  const [plannen, setPlannen] = useState(false)   // true, of een PTA-toets om te plannen
  const [weergave, setWeergave] = useState('lijst')   // lijst | pta
  const invoer = useRef(null)

  useEffect(() => {
    Promise.all([
      supabase.from('students').select('id, name, klass, year, onderwijssoort, vakken, vakken_per_periode').order('name'),
      supabase.from('toetsen_import').select('*').neq('status', 'verwijderd').order('datum'),
    ]).then(([s, t]) => {
      setLeerlingen(s.data ?? [])
      setToetsen(t.data ?? [])
    })
  }, [n])

  async function leesBestand(file) {
    if (!file) return
    setFout(null); setMelding(null)
    try {
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' })
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
      const res = leesToetsrooster(rows, leerlingen, { schooljaarVan: activeYear?.year_from })
      if (!res || !res.toetsen.length) {
        setFout('In dit bestand zijn geen toetsen gevonden. Gebruik een lijst met kolommen als Klas, Vak, Datum, Dag, Start en Einde, of het blokkenschema van de toetsweek.')
        return
      }
      // Al geplande toetsen voor dezelfde leerling, vak en datum blijven staan; open toetsen worden vervangen
      const gepland = (toetsen ?? []).filter(t => t.status === 'gepland')
      const nieuw = res.toetsen.filter(t => !gepland.some(g => g.student_id && g.student_id === t.student_id && g.vak === t.vak && g.datum === t.datum))
      const openIds = (toetsen ?? []).filter(t => t.status === 'open' && t.bron !== 'handmatig').map(t => t.id)
      if (openIds.length) await supabase.from('toetsen_import').delete().in('id', openIds)
      for (let i = 0; i < nieuw.length; i += 500) {
        const { error } = await supabase.from('toetsen_import').insert(nieuw.slice(i, i + 500).map(t => ({ ...t, bron: file.name.slice(0, 200), status: 'open' })))
        if (error) { setFout(error.message); return }
      }
      const gekoppeld = res.toetsen.filter(t => t.student_id)
      const aantalLln = new Set(gekoppeld.map(t => t.student_id)).size
      setMelding(`${file.name}: ${gekoppeld.length} toetsen voor ${aantalLln} leerling${aantalLln === 1 ? '' : 'en'}${res.toetsen.length > gekoppeld.length ? ` (${res.toetsen.length - gekoppeld.length} zonder leerling die dit vak volgt)` : ''}. ${res.uitleg} ${res.meldingen.join(' ')}`)
      setN(x => x + 1)
    } catch (e) {
      setFout(`Het bestand kon niet worden gelezen: ${e.message}`)
    } finally {
      if (invoer.current) invoer.current.value = ''
    }
  }

  // Eén toets in de planner zetten
  async function plan(t) {
    if (!t.student_id || !t.datum) return { fout: 'Deze toets heeft geen leerling of datum.' }
    const minuten = t.duur_minuten || STANDAARD_MINUTEN
    // Zonder starttijd: het eerste lesuur
    const begin = naarTijdVeld(naarMinuten(t.tijdstip || '08:25'))
    const note = toetsNotitie({ vak: t.vak, onderwerp: [t.onderwerp, t.lokaal ? `lokaal ${t.lokaal}` : ''].filter(Boolean).join(' · '), minuten, pta: /\bPTA\b/i.test(t.onderwerp ?? '') })
    const r = await bewaarToets({ studentId: t.student_id, datum: t.datum, bestaandSlotId: null, begin, minuten, note })
    if (r.fout) return r
    await supabase.from('toetsen_import').update({ status: 'gepland', gepland_datum: t.datum, gepland_slot: r.slotId }).eq('id', t.id)
    return r
  }

  async function planEen(t) {
    setBezig(t.id); setFout(null)
    const r = await plan(t)
    setBezig(null)
    if (r.fout) setFout(`${t.student_naam} – ${t.vak}: ${r.fout}`)
    setN(x => x + 1)
  }

  async function planAlles(lijst) {
    if (!window.confirm(`${lijst.length} toetsen in de planner zetten?`)) return
    setBezig('alles'); setFout(null)
    const fouten = []
    for (const t of lijst) {
      const r = await plan(t)
      if (r.fout) fouten.push(`${t.student_naam} – ${t.vak}: ${r.fout}`)
    }
    setBezig(null)
    if (fouten.length) setFout(`${fouten.length} toets${fouten.length === 1 ? '' : 'en'} niet ingepland: ${fouten.slice(0, 5).join('; ')}${fouten.length > 5 ? '…' : ''}`)
    setN(x => x + 1)
  }

  async function verwijder(t) {
    await supabase.from('toetsen_import').update({ status: 'verwijderd' }).eq('id', t.id)
    setN(x => x + 1)
  }

  const perId = useMemo(() => Object.fromEntries(leerlingen.map(s => [s.id, s])), [leerlingen])
  const zichtbaar = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    return (toetsen ?? []).filter(t => (filter === 'alle' || t.status === filter)
      && (!q || (t.student_naam ?? '').toLowerCase().includes(q) || (t.klas ?? '').toLowerCase().includes(q) || (t.vak ?? '').toLowerCase().includes(q)))
  }, [toetsen, filter, zoek])
  const groepen = useMemo(() => {
    const g = {}
    zichtbaar.forEach(t => { (g[t.student_id ?? `geen|${t.klas}`] ??= []).push(t) })
    return Object.entries(g).sort(([, a], [, b]) => (a[0].student_naam ?? '').localeCompare(b[0].student_naam ?? '', 'nl'))
  }, [zichtbaar])
  const open = (toetsen ?? []).filter(t => t.status === 'open' && t.student_id && t.datum)
  // Hoeveel leerlingen per gekoppelde toets
  const groepGrootte = useMemo(() => {
    const m = {}
    ;(toetsen ?? []).forEach(t => { if (t.groep_id && t.status !== 'verwijderd') m[t.groep_id] = (m[t.groep_id] ?? 0) + 1 })
    return m
  }, [toetsen])

  return (
    <div style={P.page}>
      <AppBar product="plan_it" backTo="/" />
      <div style={P.inhoud}>
        <div style={P.kopRij}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={P.titel}>Toetsen</h1>
            <p style={P.sub}>Plan een toets voor een of meer leerlingen, plan PTA-toetsen, of lees een toetsrooster uit Excel in</p>
          </div>
          <input ref={invoer} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={e => leesBestand(e.target.files?.[0])} />
          <button style={P.knop} onClick={() => invoer.current?.click()} disabled={alleenBekijken} title={alleenBekijken ? 'Dit schooljaar is afgesloten' : undefined}>Excel kiezen…</button>
          <button style={P.knopBlauw} onClick={() => setPlannen(true)} disabled={!toetsen || alleenBekijken} title={alleenBekijken ? 'Dit schooljaar is afgesloten' : undefined}>+ Toets plannen</button>
        </div>

        <div style={S.schakel} role="tablist">
          {[['lijst', 'Toetsenlijst'], ['pta', 'PTA-toetsen']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={weergave === k} onClick={() => setWeergave(k)}
              style={{ ...S.schakelKnop, ...(weergave === k ? S.schakelAan : {}) }}>{l}</button>
          ))}
        </div>

        {weergave === 'pta' ? (
          <PtaToetsenLijst leerlingen={leerlingen} toetsen={toetsen ?? []} alleenBekijken={alleenBekijken} onPlan={t => setPlannen(t)} />
        ) : <>
        <div style={{ ...P.kaart, borderStyle: 'dashed', textAlign: 'center', color: '#77756F', fontSize: 13.5 }}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); leesBestand(e.dataTransfer.files?.[0]) }}>
          Sleep hier een Excel-bestand naartoe: een lijst met kolommen als <b>Klas, Vak, Datum, Start, Einde</b>, of het <b>blokkenschema</b> van de toetsweek.
          De leerlingen worden gekoppeld op klas en vak.
        </div>
        {melding && <p style={P.gelukt}>✓ {melding}</p>}
        {fout && <p style={P.fout}>{fout}</p>}

        <div style={P.kopRij}>
          <input style={P.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek leerling, klas of vak…" />
          <select style={P.input} value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="open">Nog te plannen</option>
            <option value="gepland">Ingepland</option>
            <option value="alle">Alle</option>
          </select>
          <span style={{ flex: 1 }} />
          {open.length > 0 && (
            <button style={P.knopBlauw} disabled={!!bezig} onClick={() => planAlles(open)}>
              {bezig === 'alles' ? 'Bezig…' : `Alle ${open.length} open toetsen inplannen`}
            </button>
          )}
        </div>

        {toetsen === null && <p style={P.leeg}>Laden…</p>}
        {toetsen && groepen.length === 0 && <div style={P.kaart}><p style={P.leeg}>{toetsen.length ? 'Niets gevonden met dit filter.' : 'Nog geen toetsen. Plan er een of lees een Excel-bestand in.'}</p></div>}

        {groepen.map(([sleutel, lijst]) => {
          const s = perId[lijst[0].student_id]
          return (
            <div key={sleutel} style={P.kaart}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
                <h2 style={{ ...P.kaartTitel, margin: 0 }}>{lijst[0].student_naam}</h2>
                {s && klasTekst(s) && <span style={P.chip}>{klasTekst(s)}</span>}
                {s && <button style={{ ...P.knop, padding: '3px 10px', marginLeft: 'auto' }} onClick={() => navigate(`/week?leerling=${s.id}`)}>Planner</button>}
              </div>
              <table style={P.tabel}>
                <tbody>
                  {lijst.map(t => (
                    <tr key={t.id}>
                      <td style={{ ...P.td, fontWeight: 600, width: 90 }}>{t.vak}</td>
                      <td style={{ ...P.td, whiteSpace: 'nowrap' }}>{t.datum ? datumKort(t.datum) : <span style={{ color: '#C2410C' }}>geen datum</span>}</td>
                      <td style={{ ...P.td, whiteSpace: 'nowrap', color: '#77756F' }}>{t.tijdstip ?? 'heel lesuur'}{t.duur_minuten ? ` · ${t.duur_minuten} min` : ''}</td>
                      <td style={{ ...P.td, color: '#77756F' }}>
                        {[t.onderwerp, t.lokaal ? `lokaal ${t.lokaal}` : '', t.pta ? 'PTA' : ''].filter(Boolean).join(' · ')}
                        {t.groep_id && groepGrootte[t.groep_id] > 1 && <span style={{ ...P.chip, marginLeft: 6 }} title="Gekoppelde toets: deze leerlingen maken dezelfde toets">🔗 {groepGrootte[t.groep_id]} lln</span>}
                        {t.docent_email && <span style={{ ...P.chip, marginLeft: 6 }} title={`Agenda-uitnodiging voor ${t.docent_email}`}>✉ {t.docent_email.split('@')[0]}</span>}
                      </td>
                      <td style={{ ...P.td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {t.status === 'gepland'
                          ? <span style={{ ...P.chip, background: '#D1FAE5', color: '#065F46' }}>✓ ingepland</span>
                          : t.student_id && t.datum && (
                            <button style={{ ...P.knop, padding: '4px 12px' }} disabled={!!bezig} onClick={() => planEen(t)}>
                              {bezig === t.id ? 'Bezig…' : 'Inplannen'}
                            </button>
                          )}{' '}
                        <button style={{ ...P.knop, padding: '4px 10px' }} onClick={() => verwijder(t)} aria-label="Uit de lijst halen" title="Uit de lijst halen (de planner blijft ongewijzigd)">✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        })}
        </>}
      </div>
      {plannen && (
        <ToetsPlannen leerlingen={leerlingen} toetsen={toetsen ?? []} ptaToets={plannen === true ? null : plannen}
          onKlaar={() => { if (weergave === 'lijst') setFilter('gepland'); setN(x => x + 1) }} onClose={() => setPlannen(false)} />
      )}
    </div>
  )
}

const S = {
  schakel: { display: 'inline-flex', alignSelf: 'flex-start', background: '#EDEBE7', borderRadius: 999, padding: 3, gap: 2 },
  schakelKnop: { border: 0, background: 'transparent', borderRadius: 999, padding: '6px 16px', fontSize: 13.5, fontWeight: 600, color: '#55534E', cursor: 'pointer', fontFamily: 'inherit' },
  schakelAan: { background: '#fff', color: '#1E1F22', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' },
}
