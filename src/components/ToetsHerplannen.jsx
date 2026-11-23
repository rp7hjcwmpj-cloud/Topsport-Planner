import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { COLORS, DAYS, addDays, formatDate, getMonday, getWeekNumber } from '../lib/slots'
import { LESUREN, datumKort, toetsenInVerlof } from '../lib/verlof'

const urenTekst = (slots) => `uur ${slots.map(s => s.slice(1)).join(' en ')}`

// Opeenvolgende toetsuren op één dag met dezelfde opmerking zijn één toets
function groepeerToetsen(regels) {
  const toetsen = []
  for (const r of regels) {
    const vorige = toetsen.at(-1)
    const sluitAan = vorige && vorige.date === r.date && vorige.note === (r.note ?? null)
      && Number(vorige.slots.at(-1).slice(1)) + 1 === Number(r.slot_id.slice(1))
    if (sluitAan) vorige.slots.push(r.slot_id)
    else toetsen.push({ date: r.date, note: r.note ?? null, slots: [r.slot_id] })
  }
  return toetsen
}

/**
 * Toets herplannen bij een goedgekeurde verlofaanvraag.
 * Toont twee weken van het rooster van de leerling in het klein. Groen = de
 * leerling is aanwezig op school, wit = nog niets ingepland; alleen die uren
 * zijn te kiezen. Een 2-uurs toets vraagt twee uren op dezelfde dag.
 */
export default function ToetsHerplannen({ aanvraag, onVerplaatst, onTerug }) {
  const vandaag = formatDate(new Date())
  const [toetsen, setToetsen]   = useState(null)
  const [welke, setWelke]       = useState(0)
  const [start, setStart]       = useState(() => {
    const nu = new Date()
    return getMonday([0, 6].includes(nu.getDay()) ? addDays(nu, 2) : nu)   // in het weekend: volgende week
  })
  const [rooster, setRooster]   = useState({})
  const [keuze, setKeuze]       = useState({ date: null, slots: [] })
  const [bezig, setBezig]       = useState(false)
  const [fout, setFout]         = useState(null)

  // Welke toetsen staan er nog in de verlofperiode?
  useEffect(() => {
    supabase.from('schedule_entries').select('date, slot_id, note')
      .eq('student_id', aanvraag.student_id).eq('color', 'yellow')
      .gte('date', aanvraag.datum_van).lte('date', aanvraag.datum_tot)
      .then(({ data }) => setToetsen(groepeerToetsen(toetsenInVerlof(aanvraag, data ?? []))))
  }, [aanvraag])

  // Rooster van de leerling voor de twee getoonde weken
  useEffect(() => {
    let actief = true
    supabase.from('schedule_entries').select('date, slot_id, color')
      .eq('student_id', aanvraag.student_id)
      .gte('date', formatDate(start)).lte('date', formatDate(addDays(start, 11)))
      .then(({ data }) => {
        if (!actief) return
        const map = {}
        data?.forEach(e => { map[`${e.date}|${e.slot_id}`] = e.color })
        setRooster(map)
      })
    return () => { actief = false }
  }, [aanvraag.student_id, start])

  const toets = toetsen?.[welke] ?? null
  const nodig = toets?.slots.length ?? 1
  const weken = useMemo(() => [start, addDays(start, 7)], [start])

  function kies(date, slotId) {
    setFout(null)
    setKeuze(k => {
      if (k.date !== date) return { date, slots: [slotId] }
      if (k.slots.includes(slotId)) return { date, slots: k.slots.filter(s => s !== slotId) }
      return k.slots.length >= nodig ? { date, slots: [slotId] } : { date, slots: [...k.slots, slotId] }
    })
  }

  async function akkoord() {
    setBezig(true); setFout(null)
    const naar = [...keuze.slots].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
    const { data, error } = await supabase.rpc('verlof_toets_verplaatsen', {
      p_id: aanvraag.id, p_van_datum: toets.date, p_van_slots: toets.slots,
      p_naar_datum: keuze.date, p_naar_slots: naar,
    })
    setBezig(false)
    if (error) { setFout(error.message || 'Verplaatsen is niet gelukt. Probeer het opnieuw.'); return }
    onVerplaatst(data, `Toets verplaatst door ${data.toets_verplaatst_door_naam ?? 'jou'} naar ${datumKort(keuze.date)}, ${urenTekst(naar)}.`)
  }

  // Er staat geen toets meer in het verlof (bijvoorbeeld handmatig verplaatst
  // of verwijderd): de aanvraag kan dan zonder herplannen worden afgerond.
  async function rondAf() {
    setBezig(true); setFout(null)
    const { data, error } = await supabase.rpc('verlof_toets_afgerond', { p_id: aanvraag.id })
    setBezig(false)
    if (error) { setFout('Afronden is niet gelukt. Probeer het opnieuw.'); return }
    onVerplaatst(data, 'De aanvraag is afgerond.')
  }

  if (!toetsen) return <p style={S.grijs}>Laden…</p>
  if (toetsen.length === 0) {
    return (
      <>
        <p style={S.grijs}>
          In deze verlofperiode staat geen toets meer in de planner. Je kunt de aanvraag afronden;
          de melding verdwijnt dan.
        </p>
        {fout && <p style={S.fout}>{fout}</p>}
        <div style={S.voet}>
          <button style={S.terug} onClick={onTerug} disabled={bezig}>Terug</button>
          <button style={S.akkoord} onClick={rondAf} disabled={bezig}>Aanvraag afronden</button>
        </div>
      </>
    )
  }

  return (
    <>
      <div style={S.naam}>{aanvraag.students?.name ?? 'Leerling'}</div>

      {toetsen.length > 1 && (
        <div style={S.toetsKeuze}>
          {toetsen.map((t, i) => (
            <button key={`${t.date}|${t.slots[0]}`} type="button"
              onClick={() => { setWelke(i); setKeuze({ date: null, slots: [] }) }}
              style={{ ...S.toetsBtn, ...(i === welke ? S.toetsBtnAan : {}) }}>
              {datumKort(t.date)}, {urenTekst(t.slots)}
            </button>
          ))}
        </div>
      )}
      <div style={S.toetsInfo}>
        <strong>{toets.note || 'Toets'}</strong>
        <div>Staat nu op {datumKort(toets.date)}, {urenTekst(toets.slots)}.{' '}
          Kies {nodig === 1 ? 'een nieuw lesuur' : `${nodig} lesuren op dezelfde dag`}.</div>
      </div>

      <div style={S.weekNav}>
        <button type="button" style={S.pijl} onClick={() => setStart(d => addDays(d, -7))}
          disabled={formatDate(addDays(start, 4)) < vandaag} aria-label="Week eerder">‹</button>
        <span style={S.weekTitel}>Week {getWeekNumber(start)} en {getWeekNumber(addDays(start, 7))}</span>
        <button type="button" style={S.pijl} onClick={() => setStart(d => addDays(d, 7))} aria-label="Week later">›</button>
      </div>

      <div style={S.weken}>
        {weken.map(maandag => (
          <table key={formatDate(maandag)} style={S.tabel}>
            <thead>
              <tr>
                <th style={S.hoek}>wk {getWeekNumber(maandag)}</th>
                {DAYS.map((d, i) => (
                  <th key={d.key} style={S.dagKop}>{d.label} {addDays(maandag, i).getDate()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {LESUREN.map(uur => (
                <tr key={uur.id}>
                  <td style={S.uurKop} title={uur.time}>{uur.id.slice(1)}</td>
                  {DAYS.map((d, i) => {
                    const ds    = formatDate(addDays(maandag, i))
                    const kleur = rooster[`${ds}|${uur.id}`] ?? null
                    const vrij  = ds >= vandaag && (kleur === null || kleur === 'green')
                    const gekozen = keuze.date === ds && keuze.slots.includes(uur.id)
                    const stijl = gekozen ? S.celGekozen
                      : !vrij ? { ...S.celBezet, backgroundColor: kleur ? COLORS[kleur]?.bg : '#EFEBE6' }
                      : kleur === 'green' ? S.celAanwezig : S.celLeeg
                    return (
                      <td key={d.key} style={S.celPlek}>
                        <button type="button" disabled={!vrij} onClick={() => kies(ds, uur.id)}
                          style={{ ...S.cel, ...stijl }}
                          title={`${datumKort(ds)} uur ${uur.id.slice(1)} (${uur.time}) – ${
                            ds < vandaag ? 'voorbij' : kleur === 'green' ? 'aanwezig' : kleur ? COLORS[kleur]?.label : 'nog niets ingepland'}`}
                          aria-label={`${datumKort(ds)} uur ${uur.id.slice(1)}`} aria-pressed={gekozen}>
                          {gekozen ? '✓' : ''}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>

      <div style={S.legenda}>
        <span><i style={{ ...S.blokje, ...S.celAanwezig }} /> aanwezig op school</span>
        <span><i style={{ ...S.blokje, ...S.celLeeg }} /> nog niets ingepland</span>
        <span><i style={{ ...S.blokje, backgroundColor: '#EFEBE6', border: '1px solid #E7E4DE' }} /> niet beschikbaar</span>
      </div>

      {fout && <p style={S.fout}>{fout}</p>}

      <div style={S.voet}>
        <button style={S.terug} onClick={onTerug} disabled={bezig}>Terug</button>
        <button style={{ ...S.akkoord, ...(keuze.slots.length === nodig ? {} : { opacity: 0.5 }) }}
          onClick={akkoord} disabled={bezig || keuze.slots.length !== nodig}>
          {bezig ? 'Verplaatsen…' : keuze.slots.length === nodig
            ? `Akkoord: naar ${datumKort(keuze.date)}` : 'Akkoord'}
        </button>
      </div>
    </>
  )
}

const S = {
  grijs: { color: '#77756F', fontSize: 14, margin: 0 },
  naam: { fontSize: 15, fontWeight: 800, color: '#1E1F22' },
  toetsKeuze: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  toetsBtn: {
    padding: '5px 10px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 12.5, fontWeight: 700, color: '#666', cursor: 'pointer', fontFamily: 'inherit',
  },
  toetsBtnAan: { borderColor: '#2D82B5', background: '#E5EFF6', color: '#2D82B5' },
  toetsInfo: {
    background: '#FFF7E0', border: '1.5px solid #FFC107', borderRadius: 8, padding: '8px 10px',
    fontSize: 13, color: '#6B4E00', display: 'flex', flexDirection: 'column', gap: 2,
  },
  weekNav: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 },
  weekTitel: { fontSize: 13, fontWeight: 800, color: '#1E1F22' },
  pijl: {
    width: 28, height: 28, borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    color: '#2D82B5', fontSize: 18, lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit', padding: '0 0 2px',
  },
  weken: { display: 'flex', gap: 14, flexWrap: 'wrap' },
  tabel: { flex: '1 1 210px', borderCollapse: 'separate', borderSpacing: 2, tableLayout: 'fixed' },
  hoek: { width: 30, fontSize: 10, fontWeight: 700, color: '#A8A59F', textAlign: 'left' },
  dagKop: { fontSize: 11, fontWeight: 800, color: '#7D3A00', background: '#F1EFEB', borderRadius: 5, padding: '2px 0' },
  uurKop: { fontSize: 11, fontWeight: 700, color: '#77756F', textAlign: 'center' },
  celPlek: { padding: 0 },
  cel: {
    display: 'block', width: '100%', height: 22, borderRadius: 5, padding: 0, boxSizing: 'border-box',
    fontSize: 13, fontWeight: 800, lineHeight: '18px', fontFamily: 'inherit',
  },
  celAanwezig: { backgroundColor: '#8FD3A0', border: '2px solid #28A745', color: '#155724', cursor: 'pointer' },
  celLeeg: { backgroundColor: '#fff', border: '1.5px dashed #BDB5AB', cursor: 'pointer' },
  celBezet: { border: '1px solid #E7E4DE', opacity: 0.55, cursor: 'not-allowed' },
  celGekozen: { backgroundColor: '#2D82B5', border: '2px solid #7D3A00', color: '#fff', cursor: 'pointer' },
  legenda: { display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11.5, color: '#666' },
  blokje: { display: 'inline-block', width: 12, height: 12, borderRadius: 3, verticalAlign: -2, marginRight: 4, boxSizing: 'border-box' },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  voet: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  terug: {
    padding: '7px 14px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
    fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  akkoord: {
    padding: '7px 16px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
