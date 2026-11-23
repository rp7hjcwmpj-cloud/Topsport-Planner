import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import { SCHOOL_SLOTS, COLORS, DAYS, getWeekDates, formatDate, getWeekNumber, addDays } from '../lib/slots'
import { klasBalk } from '../lib/leerling'
import Icoon from './Icoon'

/**
 * Weekplanning printen voor meerdere leerlingen.
 * Eerst een venster om leerlingen te kiezen; daarna wordt per leerling één
 * A4-pagina (liggend) opgebouwd met de weekplanning van de getoonde week:
 * statuskleur per uur, de les uit het lesrooster en ingepland huiswerk.
 * Alleen dat printoverzicht komt op papier; de rest van de app niet.
 */
export default function PrintWeekplanning({ leerlingen, weekStart, standaard, onClose }) {
  const [gekozen, setGekozen] = useState(() => new Set(standaard ? [standaard] : leerlingen.map(l => l.id)))
  const [zoek, setZoek]       = useState('')
  const [bezig, setBezig]     = useState(false)
  const [fout, setFout]       = useState(null)
  const [printData, setPrintData] = useState(null) // { leerlingen, entries, les, huiswerk }

  const dagen  = getWeekDates(weekStart)            // ma–vr
  const weekNr = getWeekNumber(weekStart)
  const bereik = `${weekStart.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} – ${addDays(weekStart, 4).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`

  const zichtbaar = useMemo(() => {
    const z = zoek.trim().toLowerCase()
    return z ? leerlingen.filter(l => l.name.toLowerCase().includes(z)) : leerlingen
  }, [leerlingen, zoek])

  const wissel = (id) => setGekozen(prev => {
    const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n
  })

  async function printen() {
    const ids = leerlingen.filter(l => gekozen.has(l.id)).map(l => l.id)
    if (!ids.length) return
    setBezig(true); setFout(null)
    const van = formatDate(dagen[0]), tot = formatDate(dagen[4])
    const [e, r, h] = await Promise.all([
      supabase.from('schedule_entries').select('student_id, date, slot_id, color, note')
        .in('student_id', ids).gte('date', van).lte('date', tot),
      supabase.from('student_rooster').select('student_id, day_of_week, slot_id, vak').in('student_id', ids),
      supabase.from('huiswerk_cards').select('student_id, vak, date, slot_id')
        .in('student_id', ids).gte('date', van).lte('date', tot),
    ])
    setBezig(false)
    if (e.error) { setFout('De planning kon niet worden geladen. Probeer het opnieuw.'); return }
    const entries = {}, les = {}, huiswerk = {}, notities = {}
    ;(e.data ?? []).forEach(x => {
      entries[`${x.student_id}|${x.date}|${x.slot_id}`] = x.color
      if (x.note) notities[`${x.student_id}|${x.date}|${x.slot_id}`] = x.note
    })
    ;(r.data ?? []).forEach(x => { les[`${x.student_id}|${x.day_of_week}|${x.slot_id}`] = x.vak })
    ;(h.data ?? []).forEach(x => { (huiswerk[`${x.student_id}|${x.date}|${x.slot_id}`] ??= []).push(x.vak) })
    setPrintData({ leerlingen: leerlingen.filter(l => gekozen.has(l.id)), entries, les, huiswerk, notities })
  }

  // Zodra het printoverzicht klaarstaat: printvenster van de browser openen
  useEffect(() => {
    if (!printData) return
    const na = () => setPrintData(null)
    window.addEventListener('afterprint', na)
    const t = setTimeout(() => window.print(), 80)
    return () => { clearTimeout(t); window.removeEventListener('afterprint', na) }
  }, [printData])

  return (
    <>
      <div style={S.overlay} onClick={() => !bezig && onClose()}>
        <div style={S.modal} onClick={e => e.stopPropagation()}>
          <div style={S.kop}>
            <div>
              <div style={S.titel}><Icoon naam="print" /> Weekplanning printen</div>
              <div style={S.sub}>Week {weekNr} · {bereik} · één pagina per leerling</div>
            </div>
            <button style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
          </div>

          <div style={S.body}>
            <div style={S.balk}>
              <input style={S.zoek} placeholder="Zoek leerling…" value={zoek} onChange={e => setZoek(e.target.value)} />
              <button type="button" style={S.linkBtn} onClick={() => setGekozen(new Set(leerlingen.map(l => l.id)))}>Alles</button>
              <button type="button" style={S.linkBtn} onClick={() => setGekozen(new Set())}>Niets</button>
            </div>
            <div style={S.lijst}>
              {zichtbaar.map(l => (
                <label key={l.id} style={{ ...S.regel, ...(gekozen.has(l.id) ? S.regelAan : {}) }}>
                  <input type="checkbox" checked={gekozen.has(l.id)} onChange={() => wissel(l.id)} style={S.vinkje} />
                  <span style={{ fontWeight: 700 }}>{l.name}</span>
                  {klasBalk(l) && <span style={S.klas}>{klasBalk(l)}</span>}
                </label>
              ))}
              {zichtbaar.length === 0 && <p style={S.leeg}>Geen leerlingen gevonden.</p>}
            </div>
            {fout && <p style={S.fout}>{fout}</p>}
          </div>

          <div style={S.voet}>
            <span style={S.teller}>{gekozen.size} van {leerlingen.length} geselecteerd</span>
            <button style={S.annuleer} onClick={onClose} disabled={bezig}>Annuleren</button>
            <button style={S.print} onClick={printen} disabled={bezig || gekozen.size === 0}>
              {bezig ? 'Klaarzetten…' : 'Printen'}
            </button>
          </div>
        </div>
      </div>

      {printData && createPortal(
        <div id="print-weekplanning">
          <style>{PRINT_CSS}</style>
          {printData.leerlingen.map(l => (
            <section key={l.id} className="pw-pagina">
              <div className="pw-kop">
                <div>
                  <div className="pw-naam">{l.name}</div>
                  <div className="pw-meta">{[klasBalk(l), l.sport].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="pw-week">Week {weekNr}<br /><span>{bereik}</span></div>
              </div>
              <table className="pw-tabel">
                <thead>
                  <tr>
                    <th className="pw-uur" />
                    {dagen.map((d, i) => (
                      <th key={i}>{DAYS[i].fullLabel}<br /><span>{d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</span></th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {SCHOOL_SLOTS.map(slot => (
                    <tr key={slot.id} className={slot.kind === 'pause' ? 'pw-pauze' : ''}>
                      <td className="pw-uur"><b>{slot.label}</b><br /><span>{slot.time}</span></td>
                      {dagen.map((d, i) => {
                        if (slot.kind === 'pause') return <td key={i} />
                        const ds = formatDate(d)
                        const kleur = COLORS[printData.entries[`${l.id}|${ds}|${slot.id}`]]
                        const vak = printData.les[`${l.id}|${i}|${slot.id}`]
                        const hw = printData.huiswerk[`${l.id}|${ds}|${slot.id}`] ?? []
                        const notitie = printData.notities[`${l.id}|${ds}|${slot.id}`]
                        return (
                          <td key={i} style={kleur ? { background: kleur.bg, borderLeft: `4px solid ${kleur.border}` } : undefined}>
                            {kleur && <div className="pw-status" style={{ color: kleur.text }}>{kleur.label}</div>}
                            {vak && <div className="pw-les">les {vak}</div>}
                            {notitie && <div className="pw-notitie">{notitie}</div>}
                            {hw.map((v, k) => <div key={k} className="pw-hw">HW {v}</div>)}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="pw-voet">
                {Object.values(COLORS).map(c => (
                  <span key={c.label}><i style={{ background: c.border }} />{c.label}</span>
                ))}
                <span className="pw-bron">2Scool Plan-it</span>
              </div>
            </section>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}

// Alleen het printoverzicht op papier; op het scherm is het onzichtbaar.
const PRINT_CSS = `
@media screen { #print-weekplanning { display: none; } }
@media print {
  @page { size: A4 landscape; margin: 10mm; }
  body > *:not(#print-weekplanning) { display: none !important; }
  #print-weekplanning { display: block; font-family: 'Nunito', system-ui, sans-serif; color: #1A1A1A; }
  #print-weekplanning * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
  .pw-pagina { break-after: page; page-break-after: always; }
  .pw-pagina:last-child { break-after: auto; page-break-after: auto; }
  .pw-kop { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 8px;
    border-bottom: 2px solid #F7941D; padding-bottom: 6px; }
  .pw-naam { font-size: 20px; font-weight: 800; }
  .pw-meta { font-size: 11px; color: #C85A00; font-weight: 700; margin-top: 2px; }
  .pw-week { text-align: right; font-size: 13px; font-weight: 800; color: #C85A00; }
  .pw-week span { font-size: 10px; color: #555; font-weight: 600; }
  .pw-tabel { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9.5px; }
  .pw-tabel th { padding: 4px; border: 1px solid #DDD7D0; background: #F0EDE8; font-size: 10px;
    text-transform: uppercase; letter-spacing: .04em; color: #7A3A0A; }
  .pw-tabel th span { text-transform: none; letter-spacing: 0; color: #555; font-weight: 600; }
  .pw-tabel td { border: 1px solid #DDD7D0; padding: 2px 4px; height: 30px; vertical-align: top; }
  .pw-tabel .pw-uur { width: 64px; background: #F8F5F2; }
  .pw-tabel td.pw-uur span { color: #888; font-size: 8.5px; }
  .pw-pauze td { height: 10px; background: #EDE9E4; }
  .pw-status { font-weight: 800; }
  .pw-notitie { color: #333; font-style: italic; font-size: 8.5px; line-height: 1.2; overflow: hidden; }
  .pw-les { color: #666; text-transform: uppercase; font-size: 8.5px; font-weight: 700; }
  .pw-hw { display: inline-block; margin-top: 1px; padding: 0 5px; border-radius: 8px;
    background: #FF7A29; color: #fff; font-weight: 800; font-size: 8.5px; }
  .pw-voet { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 6px; font-size: 9px; color: #555; align-items: center; }
  .pw-voet i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 3px; vertical-align: middle; }
  .pw-bron { margin-left: auto; color: #999; }
}
`

const S = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 520,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Nunito', system-ui, sans-serif",
  },
  kop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '18px 22px 12px', borderBottom: '1px solid #F0EAE3' },
  titel: { fontSize: 18, fontWeight: 800, color: '#1A1A1A' },
  sub: { fontSize: 13, color: '#888', marginTop: 4 },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#999', cursor: 'pointer' },
  body: { padding: '12px 22px', overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 0 },
  balk: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 },
  zoek: {
    flex: 1, padding: '8px 12px', border: '1.5px solid #E0DAD3', borderRadius: 8,
    fontSize: 14, fontFamily: 'inherit', outline: 'none',
  },
  linkBtn: {
    border: '1.5px solid #F7941D', background: '#fff', color: '#C85A00', borderRadius: 8,
    padding: '7px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  lijst: { overflowY: 'auto', maxHeight: 360, border: '1px solid #F0EAE3', borderRadius: 10 },
  regel: {
    display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', cursor: 'pointer',
    borderBottom: '1px solid #F5F1EC', fontSize: 14,
  },
  regelAan: { background: '#FFF8F1' },
  vinkje: { width: 16, height: 16, accentColor: '#C85A00', cursor: 'pointer' },
  klas: { fontSize: 12, color: '#999' },
  leeg: { padding: 16, color: '#999', fontSize: 13, margin: 0 },
  fout: { color: '#C0392B', fontSize: 13, margin: '10px 0 0' },
  voet: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 22px 16px', borderTop: '1px solid #F0EAE3' },
  teller: { marginRight: 'auto', fontSize: 13, color: '#888' },
  annuleer: {
    padding: '8px 16px', border: '1.5px solid #E0DAD3', borderRadius: 8, background: '#fff',
    fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  print: {
    padding: '8px 20px', border: 'none', borderRadius: 8, background: '#C85A00', color: '#fff',
    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
