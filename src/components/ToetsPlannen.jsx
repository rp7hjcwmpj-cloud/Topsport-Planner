import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { klasTekst } from '../lib/leerling'
import { datumKort } from '../lib/verlof'
import { STANDAARD_LENGTES, bewaarToets, toetsNotitie, naarMinuten, naarTijd, naarTijdVeld, urenVoorToets } from '../lib/toets'
import { P } from '../lib/pagina'
import { leerjaarVan, vakkenVan, volgtVak, ptaOnderwerp, ptaDetails, geplandPerPtaToets } from '../lib/pta'

/**
 * Eén toets met de hand plannen, voor één of meer leerlingen.
 *
 * Koppelen: staat er al een toets voor hetzelfde vak, dezelfde onderwijssoort
 * en hetzelfde leerjaar (vandaag of later), dan stelt het formulier voor om de
 * nieuwe leerling(en) aan die toets te koppelen. Ze krijgen dan dezelfde datum,
 * tijd en gegevens, en dezelfde groep_id in toetsen_import.
 *
 * PTA: kies je een vak, dan stelt het formulier de PTA-toetsen van dat vak voor
 * (van het leerjaar van de gekozen leerlingen) die nog niet gepland zijn. Een
 * gekozen PTA-toets vult onderwerp en duur in en wordt bewaard in
 * toetsen_import.pta_toets_id, zodat de app weet wat al gepland is.
 *
 * Per ingeplande toets (per leerling) gaat er een mail naar de leerling en, als
 * er een medewerker gekoppeld is, een agenda-uitnodiging naar die medewerker
 * (functie toets-mail).
 */

const VAKKEN = ['NE', 'FA', 'DU', 'EN', 'SP', 'LA', 'GR', 'WI', 'WiA', 'WiB', 'NA', 'SK',
  'BI', 'AK', 'GS', 'EC', 'BEC', 'MA', 'FI', 'CKV', 'BV', 'MU', 'LO', 'INF', 'BSM']
const gelijk = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
const vandaagIso = () => naarIso(new Date())
function naarIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const nieuweId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)

// leerlingen: de leerlingen om uit te kiezen. toetsen: de toetsenlijst (voor het
// koppelen); zonder deze prop haalt het formulier hem zelf op. beginLeerling:
// een leerling die al gekozen is (vanuit de planner). ptaToets: een PTA-toets
// die al gekozen is (vanuit Toetsen → PTA-toetsen).
export default function ToetsPlannen({ leerlingen, toetsen: toetsenProp, beginLeerling, ptaToets, onKlaar, onClose }) {
  const { effectiveSchoolId } = useAuth()
  const [gekozen, setGekozen]     = useState(beginLeerling ? [beginLeerling] : [])   // student ids
  const [eigenToetsen, setEigenToetsen] = useState([])
  const toetsen = toetsenProp ?? eigenToetsen
  const [zoek, setZoek]           = useState('')
  const [klas, setKlas]           = useState('')
  const [vak, setVak]             = useState(ptaToets?.vak ?? '')
  const [onderwerp, setOnderwerp] = useState(ptaToets ? ptaOnderwerp(ptaToets) : '')
  const [datum, setDatum]         = useState(vandaagIso())
  const [begin, setBegin]         = useState('08:25')
  const [minuten, setMinuten]     = useState(ptaToets?.duur_minuten || 50)
  const [lokaal, setLokaal]       = useState('')
  const [pta, setPta]             = useState(!!ptaToets)
  const [ptaToetsId, setPtaToetsId] = useState(ptaToets?.id ?? null)
  const [ptaToetsen, setPtaToetsen] = useState([])        // PTA-toetsen
  const [inhalen, setInhalen]     = useState(new Set())   // "pta_toets_id|student_id": uit vorig jaar, nog plannen
  const [ptaGepland, setPtaGepland] = useState(new Map()) // pta_toets_id → Set(student_id)
  const [docent, setDocent]       = useState('')
  const [uitnodiging, setUitnodiging] = useState(true)
  const [koppeling, setKoppeling] = useState(null)        // { groepId, sleutel, ids: [toetsen_import ids zonder groep_id] }
  const [lengtes, setLengtes]     = useState(STANDAARD_LENGTES)
  const [medewerkers, setMedewerkers] = useState([])
  const [bezig, setBezig]         = useState(false)
  const [fout, setFout]           = useState(null)
  const [resultaat, setResultaat] = useState(null)

  useEffect(() => {
    if (!effectiveSchoolId) return
    supabase.from('toets_lengtes').select('naam, minuten').eq('school_id', effectiveSchoolId).order('minuten')
      .then(({ data }) => {
        if (!data?.length) return
        const d = ptaToets?.duur_minuten
        setLengtes(d && !data.some(l => l.minuten === d) ? [...data, { naam: `${d} min`, minuten: d }] : data)
        setMinuten(m => data.some(l => l.minuten === m) || m === d ? m : data[0].minuten)
      })
    supabase.from('pta_toetsen').select('*').order('volgorde')
      .then(({ data }) => setPtaToetsen(data ?? []))
    supabase.from('pta_status').select('pta_toets_id, student_id').eq('status', 'plannen')
      .then(({ data }) => setInhalen(new Set((data ?? []).map(r => `${r.pta_toets_id}|${r.student_id}`))))
    supabase.from('toetsen_import').select('student_id, pta_toets_id, status').not('pta_toets_id', 'is', null)
      .then(({ data }) => setPtaGepland(geplandPerPtaToets(data)))
    supabase.rpc('toets_ontvangers', { p_school: effectiveSchoolId })
      .then(({ data }) => setMedewerkers(data ?? []))
    if (!toetsenProp) {
      supabase.from('toetsen_import').select('*').eq('status', 'gepland').gte('datum', vandaagIso()).order('datum')
        .then(({ data }) => setEigenToetsen(data ?? []))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveSchoolId])

  const perId = useMemo(() => Object.fromEntries(leerlingen.map(s => [s.id, s])), [leerlingen])
  const klassen = useMemo(() => [...new Set(leerlingen.map(s => s.klass).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl', { numeric: true })), [leerlingen])
  const gekozenLln = gekozen.map(id => perId[id]).filter(Boolean)

  // Vakkeuze: de vakken van de gekozen leerlingen eerst, daarna de vaste lijst
  const vakOpties = useMemo(() => {
    const eigen = [...new Set(gekozenLln.flatMap(vakkenVan))]
    return [...eigen, ...VAKKEN.filter(v => !eigen.some(e => gelijk(e, v)))]
  }, [gekozenLln])

  // Zoekresultaten om leerlingen toe te voegen
  const hits = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    if (!q) return []
    return leerlingen.filter(s => !gekozen.includes(s.id) && ((s.name ?? '').toLowerCase().includes(q) || (s.klass ?? '').toLowerCase().includes(q))).slice(0, 8)
  }, [zoek, leerlingen, gekozen])

  // Leerlingen van de gekozen klas (en met het vak, als dat al gekozen is)
  const klasLln = useMemo(() => !klas ? [] : leerlingen.filter(s => s.klass === klas && !gekozen.includes(s.id)
    && (!vak || vakkenVan(s).some(v => gelijk(v, vak)))), [klas, vak, leerlingen, gekozen])

  // ── PTA: toetsen van dit vak en leerjaar die nog niet (voor iedereen) gepland zijn ──
  const gekozenPta = ptaToetsen.find(t => t.id === ptaToetsId) ?? (ptaToets?.id === ptaToetsId ? ptaToets : null)
  // Moet deze leerling deze PTA-toets nog maken? (dit schooljaar, of uit vorig jaar met "nog plannen")
  const hoortBij = (t, s) => leerjaarVan(s) === t.leerjaar && (t.dit_jaar || inhalen.has(`${t.id}|${s.id}`))
  const ptaVoorstellen = useMemo(() => {
    if (!vak || !gekozenLln.length || ptaToetsId) return []
    return ptaToetsen
      .filter(t => gelijk(t.vak, vak))
      .map(t => ({ t, nogNiet: gekozenLln.filter(s => hoortBij(t, s) && !ptaGepland.get(t.id)?.has(s.id)) }))
      .filter(x => x.nogNiet.length)
      .sort((a, b) => (a.t.periode ?? 9) - (b.t.periode ?? 9) || (a.t.volgorde ?? 0) - (b.t.volgorde ?? 0))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vak, gekozenLln, ptaToetsId, ptaToetsen, ptaGepland, inhalen])
  // Bij een gekozen PTA-toets: wie hem al heeft, en wie hem nog moet maken
  const alGepland = gekozenPta ? gekozenLln.filter(s => ptaGepland.get(gekozenPta.id)?.has(s.id)) : []
  const ptaNogTeDoen = useMemo(() => !gekozenPta ? [] : leerlingen.filter(s => !gekozen.includes(s.id)
    && hoortBij(gekozenPta, s) && volgtVak(s, gekozenPta.vak) && !ptaGepland.get(gekozenPta.id)?.has(s.id)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [gekozenPta, leerlingen, gekozen, ptaGepland, inhalen])

  function kiesPta(t) {
    setPtaToetsId(t.id)
    setOnderwerp(ptaOnderwerp(t))
    setPta(true)
    if (t.duur_minuten) {
      setMinuten(t.duur_minuten)
      if (!lengtes.some(l => l.minuten === t.duur_minuten)) setLengtes(ls => [...ls, { naam: `${t.duur_minuten} min`, minuten: t.duur_minuten }])
    }
  }

  // ── Koppelen: bestaande toetsen met hetzelfde vak, onderwijssoort en leerjaar ──
  const kandidaten = useMemo(() => {
    if (!vak || !gekozenLln.length) return []
    const profielen = gekozenLln.map(s => `${String(s.onderwijssoort ?? '').toLowerCase()}|${s.year ?? ''}`)
    const vanaf = vandaagIso()
    const groepen = new Map()
    for (const t of toetsen ?? []) {
      if (t.status !== 'gepland' || !t.datum || t.datum < vanaf || !gelijk(t.vak, vak) || !t.student_id) continue
      const s = perId[t.student_id]
      if (!s || !profielen.includes(`${String(s.onderwijssoort ?? '').toLowerCase()}|${s.year ?? ''}`)) continue
      const sleutel = t.groep_id ?? `${t.vak}|${t.datum}|${t.tijdstip ?? ''}`
      const g = groepen.get(sleutel) ?? { sleutel, groepId: t.groep_id ?? null, rijen: [] }
      g.rijen.push(t)
      groepen.set(sleutel, g)
    }
    return [...groepen.values()]
      .filter(g => !gekozen.every(id => g.rijen.some(r => r.student_id === id)))   // niet als iedereen er al in zit
      .map(g => {
        const r = g.rijen[0], s = perId[r.student_id]
        return { ...g, voorbeeld: r, profiel: [s?.onderwijssoort, s?.year ? `leerjaar ${s.year}` : null].filter(Boolean).join(' ') }
      })
      .sort((a, b) => a.voorbeeld.datum.localeCompare(b.voorbeeld.datum))
  }, [vak, gekozenLln, gekozen, toetsen, perId])

  function koppel(g) {
    const r = g.voorbeeld
    setDatum(r.datum)
    if (r.tijdstip && /^\d{1,2}:\d{2}/.test(r.tijdstip)) setBegin(naarTijdVeld(naarMinuten(r.tijdstip)))
    if (r.duur_minuten) {
      setMinuten(r.duur_minuten)
      if (!lengtes.some(l => l.minuten === r.duur_minuten)) setLengtes(ls => [...ls, { naam: `${r.duur_minuten} min`, minuten: r.duur_minuten }])
    }
    setOnderwerp(r.onderwerp ?? '')
    setLokaal(r.lokaal ?? '')
    setPta(!!r.pta)
    if (r.pta_toets_id) setPtaToetsId(r.pta_toets_id)
    if (r.docent_email) setDocent(r.docent_email)
    setKoppeling({
      groepId: g.groepId ?? nieuweId(),
      sleutel: g.sleutel,
      ids: g.groepId ? [] : g.rijen.map(x => x.id),    // oude rijen zonder groep_id krijgen dezelfde groep
      aantal: g.rijen.length,
      omschrijving: `${r.vak} · ${g.profiel} · ${datumKort(r.datum)}${r.tijdstip ? ` om ${r.tijdstip}` : ''}`,
    })
  }

  const eind = begin && minuten ? naarTijd(naarMinuten(begin) + minuten) : null
  const uren = begin && minuten ? urenVoorToets(begin, minuten) : []
  const gekozenMedewerker = medewerkers.find(m => m.email === docent) ?? null

  async function bewaar() {
    setFout(null)
    if (!gekozen.length) { setFout('Kies minstens één leerling.'); return }
    if (!vak.trim()) { setFout('Kies of vul een vak in.'); return }
    if (!datum) { setFout('Kies een datum.'); return }
    if (!begin) { setFout('Vul een begintijd in.'); return }
    if (!uren.length) { setFout('Op dit tijdstip is er geen uur in de planner.'); return }
    setBezig(true)
    const groepId = koppeling?.groepId ?? nieuweId()
    // Een toets zonder groep_id waaraan gekoppeld wordt, krijgt nu dezelfde groep
    if (koppeling?.ids?.length) await supabase.from('toetsen_import').update({ groep_id: groepId }).in('id', koppeling.ids)

    const note = toetsNotitie({ vak, onderwerp: [onderwerp, lokaal ? `lokaal ${lokaal}` : ''].filter(Boolean).join(' · '), minuten, pta })
    const tijdstip = naarTijd(naarMinuten(begin))
    const gelukt = [], mislukt = [], mailFouten = []
    for (const s of gekozenLln) {
      const r = await bewaarToets({ studentId: s.id, datum, bestaandSlotId: null, begin, minuten, note })
      if (r.fout) { mislukt.push(`${s.name}: ${r.fout}`); continue }
      const { error } = await supabase.from('toetsen_import').insert({
        student_id: s.id, student_naam: s.name, klas: s.klass ?? null, vak: vak.trim(), datum, tijdstip,
        duur_minuten: minuten, lokaal: lokaal.trim() || null, onderwerp: onderwerp.trim() || null,
        bron: 'handmatig', status: 'gepland', gepland_datum: datum, gepland_slot: r.slotId,
        groep_id: groepId, pta, docent_email: docent || null, pta_toets_id: ptaToetsId,
      })
      if (error) mislukt.push(`${s.name}: staat in de planner, maar niet in de toetsenlijst (${error.message})`)
      gelukt.push(s.name)
      // Per ingeplande toets: mail naar de leerling, en een uitnodiging voor de medewerker
      const { data, error: mailError } = await supabase.functions.invoke('toets-mail', {
        body: { studentId: s.id, datum, slotId: r.slotId, afspraak: true, uitnodiging: !!docent && uitnodiging, docentEmail: docent || undefined },
      })
      if (mailError || !data?.ok) {
        const reden = data?.error || (data?.overgeslagen?.length ? data.overgeslagen.join('; ') : mailError?.message)
        mailFouten.push(`${s.name}${reden ? `: ${reden}` : ''}`)
      }
    }
    setBezig(false)
    setResultaat({ gelukt, mislukt, mailFouten })
    onKlaar?.()
  }

  // ── Na het opslaan: wat er gebeurd is ──
  if (resultaat) {
    return (
      <div style={S.overlay} onClick={onClose}>
        <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Toets gepland">
          <h2 style={S.titel}>Toets gepland</h2>
          {resultaat.gelukt.length > 0 && <p style={P.gelukt}>✓ {vak} op {datumKort(datum)} ingepland voor {resultaat.gelukt.length} leerling{resultaat.gelukt.length === 1 ? '' : 'en'}: {resultaat.gelukt.join(', ')}.</p>}
          {resultaat.mislukt.length > 0 && <p style={P.fout}>Niet gelukt: {resultaat.mislukt.join('; ')}</p>}
          {resultaat.mailFouten.length > 0 && (
            <p style={{ ...P.fout, background: '#FFF7ED', color: '#9A3412' }}>
              De toets staat in de planner, maar de mail{docent ? ' of uitnodiging' : ''} is niet (helemaal) verstuurd: {resultaat.mailFouten.join('; ')}
            </p>
          )}
          <div style={S.knoppen}><button style={P.knopBlauw} onClick={onClose}>Sluiten</button></div>
        </div>
      </div>
    )
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Toets plannen">
        <div style={S.kop}>
          <h2 style={S.titel}>Toets plannen</h2>
          <button style={S.sluit} onClick={onClose} aria-label="Sluiten">✕</button>
        </div>

        {/* ── Leerlingen ── */}
        <section style={S.blok}>
          <span style={S.label}>Leerlingen</span>
          <div style={S.chips}>
            {gekozenLln.length === 0 && <span style={S.hint}>Nog geen leerlingen gekozen.</span>}
            {gekozenLln.map(s => (
              <span key={s.id} style={S.chipLln}>
                {s.name}{klasTekst(s) ? <span style={{ color: '#77756F' }}> · {klasTekst(s)}</span> : null}
                <button type="button" style={S.chipX} onClick={() => setGekozen(g => g.filter(x => x !== s.id))} aria-label={`${s.name} verwijderen`}>✕</button>
              </span>
            ))}
          </div>
          <div style={S.rij}>
            <div style={{ position: 'relative', flex: '2 1 220px' }}>
              <input style={S.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek leerling op naam of klas…" aria-label="Leerling zoeken" />
              {hits.length > 0 && (
                <div style={S.lijst}>
                  {hits.map(s => (
                    <button key={s.id} type="button" style={S.lijstItem} onClick={() => { setGekozen(g => [...g, s.id]); setZoek('') }}>
                      {s.name} <span style={{ color: '#77756F' }}>{klasTekst(s)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <select style={{ ...S.input, flex: '1 1 120px' }} value={klas} onChange={e => setKlas(e.target.value)} aria-label="Klas">
              <option value="">Hele klas toevoegen…</option>
              {klassen.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
            {klas && (
              <button type="button" style={P.knop} disabled={!klasLln.length} onClick={() => { setGekozen(g => [...g, ...klasLln.map(s => s.id)]); setKlas('') }}>
                {klasLln.length ? `+ ${klasLln.length} leerling${klasLln.length === 1 ? '' : 'en'}${vak ? ` met ${vak}` : ''}` : 'Niemand toe te voegen'}
              </button>
            )}
          </div>
        </section>

        {/* ── Vak ── */}
        <section style={S.blok}>
          <label style={S.veld}>
            <span style={S.label}>Vak</span>
            <input style={S.input} list="toets-vakken" value={vak} onChange={e => { setVak(e.target.value); setKoppeling(null); if (gekozenPta && !gelijk(gekozenPta.vak, e.target.value)) setPtaToetsId(null) }} placeholder="Bijvoorbeeld EC" maxLength={40} />
            <datalist id="toets-vakken">{vakOpties.map(v => <option key={v} value={v} />)}</datalist>
          </label>
        </section>

        {/* ── PTA-toets ── */}
        {gekozenPta ? (
          <div style={S.ptaGekozen}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                📋 PTA-toets <b>{ptaOnderwerp(gekozenPta)}</b> · {gekozenPta.leerjaar}
                <span style={{ display: 'block', fontSize: 12, color: '#3B6E8F' }}>{ptaDetails(gekozenPta)}</span>
              </span>
              <button type="button" style={{ ...P.knop, padding: '3px 10px' }} onClick={() => setPtaToetsId(null)}>Geen PTA-toets</button>
            </div>
            {alGepland.length > 0 && <span style={{ color: '#9A3412' }}>Let op: al gepland voor {alGepland.map(s => s.name).join(', ')}.</span>}
            {ptaNogTeDoen.length > 0 && (
              <button type="button" style={{ ...P.knop, alignSelf: 'flex-start', padding: '4px 12px' }} onClick={() => setGekozen(g => [...g, ...ptaNogTeDoen.map(s => s.id)])}>
                + {ptaNogTeDoen.length} andere leerling{ptaNogTeDoen.length === 1 ? '' : 'en'} uit {gekozenPta.leerjaar} met {gekozenPta.vak} die deze toets nog niet hebben
              </button>
            )}
          </div>
        ) : ptaVoorstellen.length > 0 && (
          <div style={S.ptaVoorstel}>
            <b>Wil je een PTA-toets plannen?</b>
            <span style={S.hint}>Deze PTA-toetsen voor {vak} zijn nog niet gepland{gekozenLln.length > 1 ? ' (voor alle gekozen leerlingen)' : ''}. Kies er een om onderwerp en duur over te nemen.</span>
            {ptaVoorstellen.slice(0, 6).map(({ t, nogNiet }) => (
              <div key={t.id} style={S.kandidaat}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>{t.code}</b> {t.omschrijving}
                  <span style={{ display: 'block', fontSize: 12, color: '#77756F' }}>
                    {t.leerjaar} · {ptaDetails(t)}
                    {gekozenLln.length > 1 && nogNiet.length < gekozenLln.length ? ` · nog niet voor ${nogNiet.map(s => s.name).join(', ')}` : ''}
                  </span>
                </span>
                <button type="button" style={P.knopBlauw} onClick={() => kiesPta(t)}>Deze plannen</button>
              </div>
            ))}
            {ptaVoorstellen.length > 6 && <span style={S.hint}>En nog {ptaVoorstellen.length - 6} andere.</span>}
          </div>
        )}

        {/* ── Koppelen aan een bestaande toets ── */}
        {koppeling ? (
          <div style={S.koppelAan}>
            <span>🔗 Gekoppeld aan de toets <b>{koppeling.omschrijving}</b> ({koppeling.aantal} leerling{koppeling.aantal === 1 ? '' : 'en'} al ingepland)</span>
            <button type="button" style={{ ...P.knop, padding: '3px 10px' }} onClick={() => setKoppeling(null)}>Ontkoppelen</button>
          </div>
        ) : kandidaten.length > 0 && (
          <div style={S.koppelVoorstel}>
            <b>Deze toets bestaat misschien al</b>
            <span style={S.hint}>Er staat al een {vak}-toets voor dezelfde onderwijssoort en hetzelfde leerjaar. Koppel om dezelfde datum, tijd en gegevens over te nemen.</span>
            {kandidaten.slice(0, 4).map(g => (
              <div key={g.sleutel} style={S.kandidaat}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>{g.voorbeeld.vak}</b> · {g.profiel} · {datumKort(g.voorbeeld.datum)}{g.voorbeeld.tijdstip ? ` om ${g.voorbeeld.tijdstip}` : ''}
                  {g.voorbeeld.onderwerp ? ` · ${g.voorbeeld.onderwerp}` : ''}
                  <span style={{ display: 'block', fontSize: 12, color: '#77756F' }}>
                    {g.rijen.map(r => r.student_naam).filter(Boolean).slice(0, 5).join(', ')}{g.rijen.length > 5 ? ` en ${g.rijen.length - 5} meer` : ''}
                  </span>
                </span>
                <button type="button" style={P.knopBlauw} onClick={() => koppel(g)}>Koppelen</button>
              </div>
            ))}
          </div>
        )}

        {/* ── Gegevens van de toets ── */}
        <section style={S.blok}>
          <label style={S.veld}>
            <span style={S.label}>Onderwerp</span>
            <input style={S.input} value={onderwerp} onChange={e => setOnderwerp(e.target.value)} placeholder="Bijvoorbeeld: hoofdstuk 3 en 4" maxLength={120} />
          </label>
          <div style={S.rij}>
            <label style={{ ...S.veld, flex: '1 1 150px' }}>
              <span style={S.label}>Datum</span>
              <input type="date" style={S.input} value={datum} onChange={e => { setDatum(e.target.value); setKoppeling(null) }} />
            </label>
            <label style={{ ...S.veld, flex: '1 1 110px' }}>
              <span style={S.label}>Begintijd</span>
              <input type="time" style={S.input} value={begin} onChange={e => { setBegin(e.target.value); setKoppeling(null) }} />
            </label>
            <label style={{ ...S.veld, flex: '1 1 150px' }}>
              <span style={S.label}>Duur</span>
              <select style={S.input} value={minuten} onChange={e => setMinuten(Number(e.target.value))}>
                {lengtes.map(l => <option key={`${l.naam}|${l.minuten}`} value={l.minuten}>{l.naam}{l.naam.includes(String(l.minuten)) ? '' : ` (${l.minuten} min)`}</option>)}
              </select>
            </label>
          </div>
          {eind && <span style={S.hint}>{begin} – {eind}{uren.length ? ` · in de planner: ${uren.map(u => u.label ?? u.id).join(', ')}` : ' · valt buiten de lesuren'}</span>}
          <div style={S.rij}>
            <label style={{ ...S.veld, flex: '1 1 150px' }}>
              <span style={S.label}>Lokaal</span>
              <input style={S.input} value={lokaal} onChange={e => setLokaal(e.target.value)} placeholder="Optioneel" maxLength={40} />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, flex: '1 1 150px', paddingTop: 18 }}>
              <input type="checkbox" checked={pta} onChange={e => setPta(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
              PTA-toets
            </label>
          </div>
        </section>

        {/* ── Medewerker met agenda-uitnodiging ── */}
        <section style={S.blok}>
          <label style={S.veld}>
            <span style={S.label}>Docent of medewerker koppelen</span>
            <select style={S.input} value={docent} onChange={e => setDocent(e.target.value)}>
              <option value="">Niemand</option>
              {medewerkers.map(m => <option key={m.email} value={m.email}>{m.naam} ({{ coordinator: 'coördinator', admin: 'beheerder' }[m.role] ?? m.role})</option>)}
            </select>
          </label>
          {docent && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={uitnodiging} onChange={e => setUitnodiging(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
              {gekozenMedewerker?.naam ?? 'Deze medewerker'} krijgt per leerling een Outlook-uitnodiging (anders een mail met agendabestand)
            </label>
          )}
          <span style={S.hint}>Elke leerling krijgt een mail met de toets en een agendabestand.</span>
        </section>

        {fout && <p style={P.fout}>{fout}</p>}
        <div style={S.knoppen}>
          <button style={P.knop} onClick={onClose} disabled={bezig}>Annuleren</button>
          <button style={P.knopBlauw} onClick={bewaar} disabled={bezig}>
            {bezig ? 'Bezig met plannen…' : `Plannen${gekozen.length > 1 ? ` voor ${gekozen.length} leerlingen` : ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}

const S = {
  // Boven de bovenbalk (AppBar heeft zIndex 100), zoals ToetsModal
  overlay: { position: 'fixed', inset: 0, background: 'rgba(30,31,34,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '32px 16px', overflowY: 'auto', zIndex: 200 },
  modal: { background: '#fff', borderRadius: 14, boxShadow: '0 10px 40px rgba(0,0,0,0.18)', width: 'min(640px, 100%)', padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14, boxSizing: 'border-box', margin: 'auto 0' },
  kop: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  titel: { fontSize: 18, fontWeight: 700, margin: 0, color: '#1E1F22' },
  sluit: { border: 0, background: 'none', fontSize: 16, cursor: 'pointer', color: '#77756F', padding: 4 },
  blok: { display: 'flex', flexDirection: 'column', gap: 8 },
  veld: { display: 'flex', flexDirection: 'column', gap: 4 },
  label: { fontSize: 12.5, fontWeight: 600, color: '#555' },
  hint: { fontSize: 12.5, color: '#77756F' },
  rij: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' },
  input: { padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', background: '#fff', boxSizing: 'border-box', width: '100%' },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chipLln: { fontSize: 13, background: '#E5EFF6', color: '#1F4E6B', borderRadius: 999, padding: '3px 6px 3px 10px', display: 'inline-flex', alignItems: 'center', gap: 2 },
  chipX: { border: 0, background: 'none', cursor: 'pointer', color: '#226A95', marginLeft: 2, fontSize: 12 },
  lijst: { position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, background: '#fff', border: '1.5px solid #E7E4DE', borderRadius: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.08)', zIndex: 2, overflow: 'hidden' },
  lijstItem: { display: 'block', width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid #EDEBE7', background: '#fff', padding: '7px 10px', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' },
  koppelVoorstel: { display: 'flex', flexDirection: 'column', gap: 8, background: '#FFF7ED', border: '1.5px solid #FED7AA', borderRadius: 10, padding: '12px 14px', fontSize: 14, color: '#7C2D12' },
  kandidaat: { display: 'flex', alignItems: 'center', gap: 10, background: '#fff', borderRadius: 8, padding: '8px 10px', fontSize: 13, color: '#1E1F22', flexWrap: 'wrap' },
  ptaVoorstel: { display: 'flex', flexDirection: 'column', gap: 8, background: '#EFF6FB', border: '1.5px solid #BFDBEE', borderRadius: 10, padding: '12px 14px', fontSize: 14, color: '#1F4E6B' },
  ptaGekozen: { display: 'flex', flexDirection: 'column', gap: 6, background: '#EFF6FB', border: '1.5px solid #BFDBEE', borderRadius: 10, padding: '10px 14px', fontSize: 13.5, color: '#1F4E6B' },
  koppelAan: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: '#ECFDF5', border: '1.5px solid #A7F3D0', borderRadius: 10, padding: '10px 14px', fontSize: 13.5, color: '#065F46' },
  knoppen: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
}
