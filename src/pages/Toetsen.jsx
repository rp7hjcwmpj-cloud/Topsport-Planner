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
import PtaOverzicht from '../components/PtaOverzicht'
import { maakPeriodeVan, zoekPtaToets, geplandPerPtaToets } from '../lib/pta'
import { P } from '../lib/pagina'

// Toetsen, altijd voor één leerling:
// - Toetsen P1, P2, P3 … (het aantal komt uit de periodes in Instellingen): per
//   periode het blokkenschema van de toetsweek uit Excel inlezen (per leerling
//   gekoppeld op klas en vak, en aan het PTA) en met één klik in de planner zetten
// - PTA-toetsen: het PTA-overzicht van de leerling (open, gepland, gemaakt)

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
  const [weergave, setWeergave] = useState(null)      // 'p1', 'p2' … | 'pta'; null = periode van vandaag
  // De pagina toont altijd één leerling; de keuze onthoudt de browser
  const [gekozenId, setGekozenId] = useState(() => { try { return localStorage.getItem('toetsen_leerling') ?? '' } catch { return '' } })
  const kiesLeerling = (id) => { setGekozenId(id); try { localStorage.setItem('toetsen_leerling', id) } catch { /* privé-venster */ } }
  const invoer = useRef(null)
  // Voor het koppelen aan het PTA
  const [ptaToetsen, setPtaToetsen] = useState([])
  const [inhalen, setInhalen] = useState(new Set())
  const [jaarDagen, setJaarDagen] = useState({ toetsweken: [], periodes: [] })

  useEffect(() => {
    Promise.all([
      supabase.from('students').select('id, name, klass, year, onderwijssoort, vakken, vakken_per_periode').order('name'),
      supabase.from('toetsen_import').select('*').neq('status', 'verwijderd').order('datum'),
      supabase.from('pta_toetsen').select('*').order('volgorde'),
      supabase.from('pta_status').select('pta_toets_id, student_id').eq('status', 'plannen'),
    ]).then(([s, t, p, k]) => {
      setLeerlingen(s.data ?? [])
      setToetsen(t.data ?? [])
      setPtaToetsen(p.data ?? [])
      setInhalen(new Set((k.data ?? []).map(r => `${r.pta_toets_id}|${r.student_id}`)))
    })
  }, [n])

  useEffect(() => {
    if (!activeYear?.id) return
    Promise.all([
      supabase.from('spec_days').select('name, date_from, date_to').eq('school_year_id', activeYear.id).eq('type', 'toetsweek'),
      supabase.from('school_periods').select('name, date_from, date_to, period_type, period_type_id').eq('school_year_id', activeYear.id),
    ]).then(([tw, pr]) => setJaarDagen({ toetsweken: tw.data ?? [], periodes: pr.data ?? [] }))
  }, [activeYear?.id])

  const periodeVan = useMemo(() => maakPeriodeVan(jaarDagen.toetsweken, jaarDagen.periodes), [jaarDagen])

  // PTA-toets bij elke rij zoeken (rijen zonder koppeling); per leerling hooguit één rij per PTA-toets
  function koppelAanPta(rijen, bestaand = toetsen ?? []) {
    const perId = Object.fromEntries(leerlingen.map(s => [s.id, s]))
    const heeft = geplandPerPtaToets(bestaand)
    const al = (sid) => new Set([...heeft].filter(([, set]) => set.has(sid)).map(([id]) => id))
    const cache = {}
    return rijen.map(r => {
      const s = perId[r.student_id]
      if (!s || r.pta_toets_id || !ptaToetsen.length) return r
      const set = cache[s.id] ??= al(s.id)
      const { id } = zoekPtaToets(r, s, ptaToetsen, { periodeVan: (d) => r.periode ?? periodeVan(d), al: set, inhalen })
      if (!id) return r
      set.add(id)
      return { ...r, pta_toets_id: id, pta: true }
    })
  }

  async function leesBestand(file) {
    if (!file) return
    setFout(null); setMelding(null)
    try {
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' })
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
      const res = leesToetsrooster(rows, leerlingen, { schooljaarVan: activeYear?.year_from })
      if (res && !res.toetsen.length && res.overgeslagen?.length) {
        const eigen = [...new Set(leerlingen.map(s => s.klass).filter(Boolean))].sort()
        setFout(`De klassen in dit bestand (${res.overgeslagen.slice(0, 8).join(', ')}) komen niet overeen met de klassen van de leerlingen in de app (${eigen.slice(0, 8).join(', ') || 'geen klassen ingevuld'}). Pas de klas aan bij Leerlingen of in het bestand.`)
        return
      }
      if (!res || !res.toetsen.length) {
        setFout('In dit bestand zijn geen toetsen gevonden. Gebruik een lijst met kolommen als Klas, Vak, Datum, Dag, Start en Einde, of het blokkenschema van de toetsweek.')
        return
      }
      // Al geplande toetsen voor dezelfde leerling, vak en datum blijven staan; open toetsen worden vervangen
      const gepland = (toetsen ?? []).filter(t => t.status === 'gepland')
      const periode = actievePeriode
      const nieuw = koppelAanPta(res.toetsen.map(t => ({ ...t, periode })).filter(t => !gepland.some(g => g.student_id && g.student_id === t.student_id && g.vak === t.vak && g.datum === t.datum)), gepland)
      const aantalPta = nieuw.filter(t => t.pta_toets_id).length
      // Open (nog niet ingeplande) toetsen van een eerder blokkenschema van deze periode worden vervangen
      const openIds = (toetsen ?? []).filter(t => t.status === 'open' && t.bron !== 'handmatig' && periodeVanRij(t) === periode).map(t => t.id)
      if (openIds.length) await supabase.from('toetsen_import').delete().in('id', openIds)
      for (let i = 0; i < nieuw.length; i += 500) {
        const { error } = await supabase.from('toetsen_import').insert(nieuw.slice(i, i + 500).map(t => ({ ...t, bron: file.name.slice(0, 200), status: 'open' })))
        if (error) { setFout(error.message); return }
      }
      const gekoppeld = res.toetsen.filter(t => t.student_id)
      const aantalLln = new Set(gekoppeld.map(t => t.student_id)).size
      setMelding(`P${periode} · ${file.name}: ${gekoppeld.length} toetsen voor ${aantalLln} leerling${aantalLln === 1 ? '' : 'en'}${res.toetsen.length > gekoppeld.length ? ` (${res.toetsen.length - gekoppeld.length} zonder leerling die dit vak volgt)` : ''}${ptaToetsen.length ? `, waarvan ${aantalPta} gekoppeld aan het PTA` : ''}. ${res.uitleg} ${res.meldingen.join(' ')}`)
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

  // Alle toetsen zonder PTA-koppeling alsnog koppelen
  async function koppelAlles() {
    setBezig('pta'); setFout(null); setMelding(null)
    const los = (toetsen ?? []).filter(t => !t.pta_toets_id && t.student_id && t.datum)
    const gekoppeld = koppelAanPta(los).filter(t => t.pta_toets_id)
    const perPta = {}
    gekoppeld.forEach(t => { (perPta[t.pta_toets_id] ??= []).push(t.id) })
    for (const [ptaId, ids] of Object.entries(perPta)) {
      const { error } = await supabase.from('toetsen_import').update({ pta_toets_id: ptaId, pta: true }).in('id', ids)
      if (error) { setFout(error.message); break }
    }
    setBezig(null)
    setMelding(`${gekoppeld.length} van ${los.length} toetsen gekoppeld aan het PTA.${los.length > gekoppeld.length ? ' Bij de rest weet de app niet zeker welke PTA-toets het is: kies die per toets met "PTA…".' : ''}`)
    setN(x => x + 1)
  }

  async function zetPta(t, ptaId) {
    const { error } = await supabase.from('toetsen_import').update({ pta_toets_id: ptaId || null, pta: ptaId ? true : t.pta }).eq('id', t.id)
    if (error) setFout(error.message)
    setN(x => x + 1)
  }

  async function verwijder(t) {
    await supabase.from('toetsen_import').update({ status: 'verwijderd' }).eq('id', t.id)
    setN(x => x + 1)
  }

  const perId = useMemo(() => Object.fromEntries(leerlingen.map(s => [s.id, s])), [leerlingen])
  // ── Periodes: Toetsen P1, P2, P3 … ──
  // De periode waarin het blokkenschema is ingelezen, anders afgeleid van de datum
  const periodeVanRij = (t) => t.periode ?? periodeVan(t.gepland_datum ?? t.datum) ?? 1
  const aantalPeriodes = useMemo(() => {
    const perSoort = {}
    jaarDagen.periodes.forEach(p => { const k = p.period_type_id ?? p.period_type ?? '-'; perSoort[k] = (perSoort[k] ?? 0) + 1 })
    const uitRijen = Math.max(0, ...(toetsen ?? []).map(t => periodeVanRij(t) ?? 0))
    return Math.max(Math.max(0, ...Object.values(perSoort)) || jaarDagen.toetsweken.length || 3, uitRijen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jaarDagen, toetsen, periodeVan])
  const vandaagIso = new Date().toISOString().slice(0, 10)
  const huidigeP = Math.min(periodeVan(vandaagIso) ?? 1, aantalPeriodes)
  const actief = weergave && (weergave === 'pta' || Number(weergave.slice(1)) <= aantalPeriodes) ? weergave : `p${huidigeP}`
  const actievePeriode = actief.startsWith('p') ? Number(actief.slice(1)) : null
  const leerlingOpties = useMemo(() => [...leerlingen].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'nl')), [leerlingen])
  const leerlingId = leerlingOpties.some(s => s.id === gekozenId) ? gekozenId : leerlingOpties[0]?.id ?? ''
  const vanLeerling = (toetsen ?? []).filter(t => t.student_id === leerlingId)
  const telPeriode = (p) => vanLeerling.filter(t => (periodeVanRij(t) ?? null) === p).length

  const zichtbaar = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    return vanLeerling.filter(t => (filter === 'alle' || t.status === filter)
      && periodeVanRij(t) === actievePeriode
      && (!q || (t.student_naam ?? '').toLowerCase().includes(q) || (t.klas ?? '').toLowerCase().includes(q) || (t.vak ?? '').toLowerCase().includes(q)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toetsen, filter, zoek, leerlingId, actief, actievePeriode, periodeVan])
  const groepen = useMemo(() => {
    const g = {}
    zichtbaar.forEach(t => { (g[t.student_id ?? `geen|${t.klas}`] ??= []).push(t) })
    return Object.entries(g).sort(([, a], [, b]) => (a[0].student_naam ?? '').localeCompare(b[0].student_naam ?? '', 'nl'))
  }, [zichtbaar])
  // Open toetsen in deze periode (en van de gekozen leerling)
  const open = vanLeerling.filter(t => t.status === 'open' && t.student_id && t.datum
    && periodeVanRij(t) === actievePeriode)
  const gekozenLln = perId[leerlingId] ?? null
  const ptaPerId = useMemo(() => Object.fromEntries(ptaToetsen.map(t => [t.id, t])), [ptaToetsen])
  const nietGekoppeld = ptaToetsen.length ? (toetsen ?? []).filter(t => !t.pta_toets_id && t.student_id && t.datum).length : 0
  const heeftPerLln = useMemo(() => geplandPerPtaToets(toetsen), [toetsen])
  // Mogelijke PTA-toetsen voor een rij zonder koppeling (voor de keuzelijst)
  const kandidatenVoor = (t) => {
    const s = perId[t.student_id]
    if (!s || !ptaToetsen.length) return []
    const al = new Set([...heeftPerLln].filter(([, set]) => set.has(s.id)).map(([id]) => id))
    return zoekPtaToets({ vak: t.vak }, s, ptaToetsen, { al, inhalen }).kandidaten
  }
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
            <p style={P.sub}>Per periode het blokkenschema van de toetsweek, en de PTA-toetsen</p>
          </div>
          <input ref={invoer} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={e => leesBestand(e.target.files?.[0])} />
        </div>

        <div style={S.kiesRij}>
          <div style={S.schakel} role="tablist" aria-label="Periode of PTA">
            {[
              ...Array.from({ length: aantalPeriodes }, (_, i) => [`p${i + 1}`, `Toetsen P${i + 1}`, telPeriode(i + 1)]),
              ['pta', 'PTA-toetsen', null],
            ].map(([k, l, aantal]) => (
              <button key={k} type="button" role="tab" aria-selected={actief === k} onClick={() => setWeergave(k)}
                style={{ ...S.schakelKnop, ...(actief === k ? S.schakelAan : {}), ...(k === 'pta' ? { marginLeft: 6 } : {}) }}>
                {l}{aantal ? <span style={S.teller}>{aantal}</span> : null}
              </button>
            ))}
          </div>
          <select style={{ ...P.input, ...S.leerlingKies, ...S.leerlingAan }} value={leerlingId} onChange={e => kiesLeerling(e.target.value)} aria-label="Leerling" disabled={!leerlingOpties.length}>
            {!leerlingOpties.length && <option value="">Geen leerlingen</option>}
            {leerlingOpties.map(s => <option key={s.id} value={s.id}>{s.name}{s.klass ? ` (${s.klass})` : ''}</option>)}
          </select>
        </div>

        {actief === 'pta' ? (
          gekozenLln
            ? <PtaOverzicht key={gekozenLln.id} student={gekozenLln} leerlingen={leerlingen} inline onClose={() => {}} />
            : <div style={P.kaart}><p style={P.leeg}>Kies een leerling.</p></div>
        ) : <>
        <div style={S.invoerKaart}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!alleenBekijken) leesBestand(e.dataTransfer.files?.[0]) }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontWeight: 700, fontSize: 14.5, color: '#1E1F22' }}>Blokkenschema toetsweek P{actievePeriode}</div>
            <div style={{ fontSize: 13, color: '#77756F', marginTop: 2 }}>
              Kies het Excel-bestand of sleep het hierheen: een lijst met kolommen als <b>Klas, Vak, Datum, Start, Einde</b>, of het blokkenschema zelf.
              De toetsen komen bij periode {actievePeriode} en worden gekoppeld aan de leerlingen (klas en vak) en het PTA.
            </div>
          </div>
          <button style={P.knopBlauw} onClick={() => invoer.current?.click()} disabled={alleenBekijken} title={alleenBekijken ? 'Dit schooljaar is afgesloten' : undefined}>
            Excel voor P{actievePeriode} kiezen…
          </button>
        </div>
        {melding && <p style={P.gelukt}>✓ {melding}</p>}
        {fout && <p style={P.fout}>{fout}</p>}

        <div style={P.kopRij}>
          <input style={P.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek vak…" />
          <select style={P.input} value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="open">Nog te plannen</option>
            <option value="gepland">Ingepland</option>
            <option value="alle">Alle</option>
          </select>
          <span style={{ flex: 1 }} />
          {nietGekoppeld > 0 && (
            <button style={P.knop} disabled={!!bezig || alleenBekijken} onClick={koppelAlles} title="Toetsen uit het blokkenschema aan de PTA-toetsen koppelen (op leerjaar, vak en periode)">
              {bezig === 'pta' ? 'Bezig…' : `Koppel aan PTA (${nietGekoppeld})`}
            </button>
          )}
          {open.length > 0 && (
            <button style={P.knopBlauw} disabled={!!bezig} onClick={() => planAlles(open)}>
              {bezig === 'alles' ? 'Bezig…' : `Alle ${open.length} open toetsen inplannen`}
            </button>
          )}
        </div>

        {toetsen === null && <p style={P.leeg}>Laden…</p>}
        {toetsen && groepen.length === 0 && <div style={P.kaart}><p style={P.leeg}>{
          !toetsen.length ? 'Nog geen toetsen. Plan er een of lees een Excel-bestand in.'
            : `Geen toetsen${gekozenLln ? ` voor ${gekozenLln.name}` : ''} in periode ${actievePeriode}${filter === 'open' ? ' die nog gepland moeten worden' : filter === 'gepland' ? ' die ingepland zijn' : ''}.`
        }</p></div>}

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
                        {t.pta_toets_id && ptaPerId[t.pta_toets_id] ? (
                          <span style={{ ...P.chip, marginLeft: 6, background: '#E5EFF6', color: '#1F4E6B' }} title={`PTA: ${ptaPerId[t.pta_toets_id].code} ${ptaPerId[t.pta_toets_id].omschrijving ?? ''}`}>
                            PTA {ptaPerId[t.pta_toets_id].code}
                            {!alleenBekijken && <button style={S.chipX} onClick={() => zetPta(t, null)} aria-label="PTA-koppeling weghalen" title="PTA-koppeling weghalen">✕</button>}
                          </span>
                        ) : !alleenBekijken && t.student_id && (() => {
                          const k = kandidatenVoor(t)
                          return k.length > 0 && (
                            <select style={S.ptaKies} value="" onChange={e => zetPta(t, e.target.value)} aria-label={`PTA-toets kiezen voor ${t.vak}`}>
                              <option value="">PTA…</option>
                              {k.map(x => <option key={x.id} value={x.id}>{x.code} {x.omschrijving}{x.periode ? ` (per ${x.periode})` : ''}</option>)}
                            </select>
                          )
                        })()}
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
    </div>
  )
}

const S = {
  invoerKaart: { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', background: '#fff', border: '1.5px dashed #D6D3CD', borderRadius: 18, padding: '14px 18px' },
  kiesRij: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  schakel: { display: 'inline-flex', flexWrap: 'wrap', background: '#EDEBE7', borderRadius: 999, padding: 3, gap: 2 },
  teller: { marginLeft: 6, fontSize: 11, fontWeight: 700, background: 'rgba(30,31,34,0.08)', borderRadius: 999, padding: '1px 7px' },
  leerlingKies: { borderRadius: 999, minWidth: 200, maxWidth: '100%' },
  leerlingAan: { borderColor: '#2D82B5', color: '#1F4E6B', fontWeight: 600 },
  schakelKnop: { border: 0, background: 'transparent', borderRadius: 999, padding: '6px 16px', fontSize: 13.5, fontWeight: 600, color: '#55534E', cursor: 'pointer', fontFamily: 'inherit' },
  chipX: { border: 0, background: 'none', cursor: 'pointer', color: '#226A95', marginLeft: 4, fontSize: 11, padding: 0 },
  ptaKies: { marginLeft: 6, fontSize: 12, padding: '2px 6px', border: '1.5px dashed #BFDBEE', borderRadius: 999, background: '#fff', color: '#1F4E6B', fontFamily: 'inherit', maxWidth: 220 },
  schakelAan: { background: '#fff', color: '#1E1F22', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' },
}
