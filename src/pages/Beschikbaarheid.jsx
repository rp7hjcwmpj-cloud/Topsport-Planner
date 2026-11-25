import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import AppBar from '../components/AppBar'
import { SCHOOL_SLOTS, DAYS, getMonday, addDays, formatDate, getWeekNumber } from '../lib/slots'

/**
 * Beschikbaarheid (Plan-it)
 * Het eigen rooster van de docent uit Zermelo, per week: per lesuur het vak,
 * de klas en het lokaal. Alleen lezen; het rooster komt uit Zermelo en de
 * server ververst het elk uur.
 *
 * De docent wordt aan Zermelo gekoppeld op e-mailadres: de beheerder kiest de
 * docent bij Instellingen → Zermelo, en het e-mailadres daar moet gelijk zijn
 * aan het schoolaccount waarmee de docent inlogt.
 */
export default function Beschikbaarheid() {
  const [weekStart, setWeekStart] = useState(() => getMonday(new Date()))
  const [antwoord, setAntwoord] = useState(null)   // { gekoppeld, actief, naam, laatst_bijgewerkt, lessen }
  const [fout, setFout] = useState(null)

  const van = formatDate(weekStart)
  const tot = formatDate(addDays(weekStart, 4))
  const vandaag = formatDate(new Date())

  useEffect(() => {
    let actief = true
    setFout(null)
    supabase.rpc('zermelo_eigen_rooster', { p_van: van, p_tot: tot }).then(({ data, error }) => {
      if (!actief) return
      if (error) { setFout(error.message || 'Het rooster kon niet worden geladen.'); return }
      setAntwoord(data)
    })
    return () => { actief = false }
  }, [van, tot])

  // "datum|uur" → [les]
  const perCel = useMemo(() => {
    const map = {}
    ;(antwoord?.lessen ?? []).forEach(l => { (map[`${l.date}|${l.slot_id}`] ??= []).push(l) })
    return map
  }, [antwoord])

  const dagen = DAYS.map((d, i) => ({ ...d, datum: formatDate(addDays(weekStart, i)) }))
  const weekLabel = `${weekStart.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} – ${addDays(weekStart, 4).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`
  const aantalLessen = (antwoord?.lessen ?? []).filter(l => !l.vervallen).length

  return (
    <div style={S.page}>
      <AppBar product="plan_it" backTo="/" />

      <div style={S.weekBar}>
        <div style={S.weekBarSide} />
        <div style={S.weekPill}>
          <button onClick={() => setWeekStart(d => addDays(d, -7))} title="Vorige week" aria-label="Vorige week" style={S.weekArrowBtn}>←</button>
          <div style={S.weekCenter}>
            <div style={S.weekNumBadge}>Week {getWeekNumber(weekStart)}</div>
            <div style={S.weekRange}>{weekLabel}</div>
          </div>
          <button onClick={() => setWeekStart(d => addDays(d, 7))} title="Volgende week" aria-label="Volgende week" style={S.weekArrowBtn}>→</button>
        </div>
        <div style={{ ...S.weekBarSide, justifyContent: 'flex-start' }}>
          <button onClick={() => setWeekStart(getMonday(new Date()))} style={S.todayBtn}>Vandaag</button>
        </div>
      </div>

      <main style={S.main}>
        <div style={S.kop}>
          <h1 style={S.h1}>Mijn beschikbaarheid</h1>
          <p style={S.sub}>
            Je rooster uit Zermelo{antwoord?.naam ? ` (${antwoord.naam})` : ''}.
            {antwoord?.laatst_bijgewerkt && ` Bijgewerkt ${new Date(antwoord.laatst_bijgewerkt).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`}
          </p>
        </div>

        {fout && <p style={S.melding}>{fout}</p>}
        {!fout && antwoord && !antwoord.actief && (
          <p style={S.melding}>De koppeling met Zermelo staat nog uit. De beheerder zet hem aan bij Instellingen → Zermelo.</p>
        )}
        {!fout && antwoord?.actief && !antwoord.gekoppeld && (
          <p style={S.melding}>
            Je account is nog niet gekoppeld aan Zermelo. Vraag de beheerder om je te kiezen bij Instellingen → Zermelo,
            met hetzelfde e-mailadres als je schoolaccount.
          </p>
        )}

        {antwoord?.gekoppeld && antwoord.actief && (
          <>
            <div style={S.tabelWrap}>
              <table style={S.tabel}>
                <thead>
                  <tr>
                    <th style={{ ...S.th, ...S.uurKol }} scope="col">Uur</th>
                    {dagen.map(d => (
                      <th key={d.key} scope="col" style={{ ...S.th, ...(d.datum === vandaag ? S.thVandaag : {}) }}>
                        {d.fullLabel}
                        <span style={S.thDatum}>{new Date(`${d.datum}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {SCHOOL_SLOTS.map(slot => slot.kind === 'pause' ? (
                    <tr key={slot.id}>
                      <td colSpan={6} style={S.pauze}>Pauze · {slot.time}</td>
                    </tr>
                  ) : (
                    <tr key={slot.id}>
                      <th scope="row" style={{ ...S.td, ...S.uurKol }}>
                        <b>{slot.id.slice(1)}</b>
                        <span style={S.tijd}>{slot.time}</span>
                      </th>
                      {dagen.map(d => {
                        const lessen = perCel[`${d.datum}|${slot.id}`] ?? []
                        return (
                          <td key={d.key} style={{ ...S.td, ...(d.datum === vandaag ? S.tdVandaag : {}) }}>
                            {lessen.length === 0
                              ? <span style={S.vrij}>vrij</span>
                              : lessen.map((l, i) => (
                                <div key={i} style={{ ...S.les, ...(l.vervallen ? S.vervallen : {}) }}
                                  title={l.vervallen ? 'Deze les vervalt' : undefined}>
                                  <span style={S.vak}>{l.vak || 'Les'}</span>
                                  {l.klassen && <span style={S.klas}>{l.klassen}</span>}
                                  {l.lokaal && <span style={S.lokaal}>lokaal {l.lokaal}</span>}
                                  {l.vervallen && <span style={S.lokaal}>vervalt</span>}
                                </div>
                              ))}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={S.voet}>
              {aantalLessen === 0
                ? 'Er staan deze week geen lessen voor je in Zermelo.'
                : `${aantalLessen} lesuur${aantalLessen === 1 ? '' : 'en'} deze week. Een lege cel betekent dat je dat uur geen les hebt.`}
            </p>
          </>
        )}
      </main>
    </div>
  )
}

const S = {
  page: {
    display: 'flex', flexDirection: 'column', minHeight: '100vh',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    backgroundColor: '#F7F6F3',
  },
  weekBar: { display: 'flex', alignItems: 'center', padding: '10px 20px', backgroundColor: '#F7F6F3', gap: 12, flexWrap: 'wrap' },
  weekBarSide: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' },
  weekPill: {
    display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, padding: '6px 10px',
    background: '#2D82B5', borderRadius: 12, boxShadow: '0 2px 10px rgba(45,130,181,0.25)',
  },
  weekArrowBtn: {
    width: 32, height: 32, borderRadius: 8, border: 'none', backgroundColor: 'rgba(255,255,255,0.18)',
    fontSize: 15, fontWeight: 700, cursor: 'pointer', color: '#fff', fontFamily: 'inherit',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  weekCenter: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, minWidth: 150 },
  weekNumBadge: {
    fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
    color: '#2D82B5', backgroundColor: '#fff', padding: '2px 10px', borderRadius: 100,
  },
  weekRange: { fontSize: 14, fontWeight: 500, color: '#fff' },
  todayBtn: {
    padding: '8px 14px', border: '2px solid #2D82B5', borderRadius: 8, backgroundColor: '#2D82B5', color: '#fff',
    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  main: { padding: '8px 20px 32px', maxWidth: 1100, width: '100%', margin: '0 auto', boxSizing: 'border-box' },
  kop: { margin: '8px 0 14px' },
  h1: { fontSize: 20, fontWeight: 700, color: '#1E1F22', margin: 0 },
  sub: { fontSize: 13, color: '#77756F', margin: '4px 0 0' },
  melding: {
    background: '#fff', border: '1px solid #E7E4DE', borderRadius: 12, padding: '14px 16px',
    fontSize: 14, color: '#44423D', lineHeight: 1.5,
  },
  tabelWrap: { overflowX: 'auto', background: '#fff', border: '1px solid #E7E4DE', borderRadius: 12 },
  tabel: { width: '100%', borderCollapse: 'collapse', minWidth: 640, fontSize: 13 },
  th: {
    padding: '10px 8px', textAlign: 'left', fontWeight: 700, color: '#1E1F22',
    borderBottom: '1px solid #E7E4DE', background: '#FBFAF8',
  },
  thVandaag: { background: '#EAF3F9', color: '#1F6690' },
  thDatum: { display: 'block', fontSize: 11, fontWeight: 500, color: '#77756F', marginTop: 2 },
  uurKol: { width: 76, textAlign: 'left', whiteSpace: 'nowrap' },
  td: { padding: '6px 8px', verticalAlign: 'top', borderBottom: '1px solid #F0EEE9', fontWeight: 400 },
  tdVandaag: { background: '#F6FAFD' },
  tijd: { display: 'block', fontSize: 11, color: '#A8A59F', marginTop: 1 },
  pauze: {
    padding: '4px 8px', fontSize: 11, color: '#A8A59F', textAlign: 'center',
    background: '#FBFAF8', borderBottom: '1px solid #F0EEE9',
  },
  vrij: { fontSize: 12, color: '#C9C6BF' },
  les: {
    display: 'flex', flexDirection: 'column', gap: 1, padding: '5px 8px', marginBottom: 3,
    borderRadius: 8, background: '#F1ECFA', borderLeft: '3px solid #6F42C1',
  },
  vervallen: { opacity: 0.5, textDecoration: 'line-through' },
  vak: { fontWeight: 700, color: '#3D2370' },
  klas: { fontSize: 12, color: '#44423D' },
  lokaal: { fontSize: 11, color: '#77756F' },
  voet: { fontSize: 12, color: '#77756F', margin: '10px 2px 0' },
}
