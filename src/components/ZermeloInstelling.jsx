import { useEffect, useMemo, useState } from 'react'
import { supabase, api } from '../lib/supabase'

const veld = { padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }
const knop = (uit, licht) => ({
  padding: '8px 16px', borderRadius: 8, border: licht ? '1.5px solid #E7E4DE' : 'none', background: licht ? '#fff' : '#2D82B5',
  color: licht ? '#333' : '#fff', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: uit ? 'not-allowed' : 'pointer', opacity: uit ? 0.5 : 1,
})
const label = { fontSize: 13, fontWeight: 600, color: '#555', display: 'block', marginBottom: 5 }

/**
 * Zermelo-koppeling (uit de weekplanning-app). De server haalt elk uur het
 * rooster op van de gekozen docenten (deze week en drie weken verder); de
 * planner toont die lessen bij de leerlingen die het vak volgen in die klas.
 * Het token blijft op de server.
 */
export default function ZermeloInstelling() {
  const [cfg, setCfg] = useState(null)
  const [tokenIngesteld, setTokenIngesteld] = useState(false)
  const [portal, setPortal] = useState('')
  const [token, setToken] = useState('')
  const [melding, setMelding] = useState(null)
  const [bezig, setBezig] = useState(null)
  const [medewerkers, setMedewerkers] = useState(null)
  const [zoek, setZoek] = useState('')
  const [klassen, setKlassen] = useState([])
  const [codes, setCodes] = useState([])

  async function laad() {
    const [{ data }, st, { data: stu }, { data: les }] = await Promise.all([
      supabase.from('zermelo_instellingen').select('*').maybeSingle(),
      api('zermelo', { body: { action: 'status' } }),
      supabase.from('students').select('klass'),
      supabase.from('zermelo_lessen').select('vak').limit(5000),
    ])
    setCfg(data ?? { actief: false, docenten: [], vak_map: {}, klas_map: {} })
    setPortal(data?.portal ?? '')
    setTokenIngesteld(!!st.data?.tokenIngesteld)
    setKlassen([...new Set((stu ?? []).map(s => s.klass).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl')))
    setCodes([...new Set((les ?? []).flatMap(l => String(l.vak ?? '').split('/')).filter(Boolean))].sort())
  }
  useEffect(() => { laad() }, [])

  async function actie(naam, body = {}) {
    setBezig(naam); setMelding(null)
    const r = await api('zermelo', { body: { action: naam, ...body } })
    setBezig(null)
    if (r.error) { setMelding({ goed: false, tekst: r.error.message }); return null }
    return r.data
  }
  async function bewaar(velden) {
    const r = await actie('instellen', velden)
    if (r) { setToken(''); await laad(); setMelding({ goed: true, tekst: 'Opgeslagen.' }) }
    return r
  }
  async function test() {
    const r = await actie('test')
    if (r) setMelding({ goed: true, tekst: `Verbonden als ${r.naam}.` })
  }
  async function vernieuw() {
    const r = await actie('vernieuwen')
    if (r) { setMelding({ goed: true, tekst: `${r.aantal} lesuren opgehaald van ${r.docenten} docent${r.docenten === 1 ? '' : 'en'}.` }); laad() }
  }
  async function laadMedewerkers() {
    const r = await actie('medewerkers')
    if (r) setMedewerkers(r)
  }

  const gekozen = cfg?.docenten ?? []
  const hits = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    if (!q || !medewerkers) return []
    return medewerkers.filter(m => !gekozen.some(g => g.code === m.code) && (m.code.toLowerCase().includes(q) || m.naam.toLowerCase().includes(q))).slice(0, 10)
  }, [zoek, medewerkers, gekozen])

  if (!cfg) return <p style={{ fontSize: 13, color: '#77756F' }}>Laden…</p>

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <p style={{ margin: 0, fontSize: 13, color: '#77756F' }}>
        Toont de lessen uit Zermelo in de planner. Maak in het Zermelo-portaal een koppelcode (Koppelingen → Koppel externe applicatie)
        en plak die hieronder; de server wisselt hem om voor een token.
        {cfg.laatst_bijgewerkt && ` Laatst opgehaald: ${new Date(cfg.laatst_bijgewerkt).toLocaleString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.`}
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div><span style={label}>Portaal</span><input style={{ ...veld, width: 220 }} value={portal} onChange={e => setPortal(e.target.value)} placeholder="schoolnaam (.zportal.nl)" /></div>
        <div><span style={label}>Koppelcode of token</span><input style={{ ...veld, width: 260 }} value={token} onChange={e => setToken(e.target.value)} placeholder={tokenIngesteld ? '•••••• (ingesteld)' : '123 456 789 012'} autoComplete="off" /></div>
        <button type="button" style={knop(!!bezig)} disabled={!!bezig} onClick={() => bewaar({ portal, ...(token ? { token } : {}) })}>{bezig === 'instellen' ? 'Bezig…' : 'Opslaan'}</button>
        <button type="button" style={knop(!!bezig || !tokenIngesteld, true)} disabled={!!bezig || !tokenIngesteld} onClick={test}>Verbinding testen</button>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input type="checkbox" checked={!!cfg.actief} onChange={e => bewaar({ actief: e.target.checked })} style={{ accentColor: '#2D82B5' }} />
        Lessen uit Zermelo tonen in de planner (elk uur bijwerken)
      </label>

      <div>
        <span style={label}>Docenten van wie het rooster wordt opgehaald</span>
        <p style={{ fontSize: 12, color: '#77756F', margin: '0 0 8px' }}>
          Deze docenten staan op het dashboard. Met het e-mailadres van hun schoolaccount zien ze ook hun eigen rooster onder Beschikbaarheid.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8, maxWidth: 620 }}>
          {gekozen.length === 0 && <span style={{ fontSize: 13, color: '#A8A59F' }}>Nog geen docenten gekozen.</span>}
          {gekozen.map(d => (
            <div key={d.code} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13, background: '#F4F8FB', border: '1px solid #E5EFF6', borderRadius: 8, padding: '5px 8px' }}>
              <span style={{ minWidth: 160, color: '#226A95' }}><b>{d.code}</b>{d.naam ? ` · ${d.naam}` : ''}</span>
              <input type="email" defaultValue={d.email ?? ''} placeholder="e-mailadres schoolaccount"
                aria-label={`E-mailadres van ${d.naam || d.code}`}
                style={{ ...veld, flex: 1, minWidth: 200, padding: '5px 8px', fontSize: 13, ...(d.email ? {} : { borderColor: '#F0B37E' }) }}
                onBlur={e => {
                  const email = e.target.value.trim().toLowerCase()
                  if (email !== (d.email ?? '')) bewaar({ docenten: gekozen.map(x => x.code === d.code ? { ...x, email } : x) })
                }} />
              <button type="button" onClick={() => bewaar({ docenten: gekozen.filter(x => x.code !== d.code) })}
                style={{ border: 0, background: 'none', cursor: 'pointer', color: '#226A95' }} aria-label={`${d.code} verwijderen`}>✕</button>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input style={{ ...veld, width: 260 }} value={zoek} onChange={e => setZoek(e.target.value)} onFocus={() => !medewerkers && tokenIngesteld && laadMedewerkers()}
            placeholder="Zoek docent (code of naam)…"
            onKeyDown={e => { if (e.key === 'Enter' && zoek.trim()) { bewaar({ docenten: [...gekozen, { code: zoek.trim().toLowerCase(), naam: '' }] }); setZoek('') } }} />
          <button type="button" style={knop(!!bezig || !gekozen.length || !tokenIngesteld, true)} disabled={!!bezig || !gekozen.length || !tokenIngesteld} onClick={vernieuw}>
            {bezig === 'vernieuwen' ? 'Ophalen…' : 'Rooster nu ophalen'}
          </button>
        </div>
        {hits.length > 0 && (
          <div style={{ border: '1.5px solid #E7E4DE', borderRadius: 8, marginTop: 6, maxWidth: 420 }}>
            {hits.map(m => (
              <button key={m.code} type="button" onClick={() => { bewaar({ docenten: [...gekozen, m] }); setZoek('') }}
                style={{ display: 'block', width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid #EDEBE7', background: '#fff', padding: '7px 10px', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
                <b>{m.code}</b> · {m.naam}
              </button>
            ))}
          </div>
        )}
      </div>

      {klassen.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600, color: '#555' }}>Klassen koppelen aan Zermelo-groepen (optioneel)</summary>
          <p style={{ fontSize: 12, color: '#77756F', margin: '6px 0' }}>Standaard telt een groep als hij de klasnaam bevat (H5 → h5 of 5h). Vul hier eigen groepnamen in, gescheiden door komma's.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
            {klassen.map(k => (
              <label key={k} style={{ fontSize: 13 }}><b>{k}</b>
                <input style={{ ...veld, width: '100%', marginTop: 3 }} defaultValue={cfg.klas_map?.[k] ?? ''}
                  onBlur={e => { const m = { ...(cfg.klas_map ?? {}) }; e.target.value.trim() ? (m[k] = e.target.value.trim()) : delete m[k]; bewaar({ klas_map: m }) }} />
              </label>
            ))}
          </div>
        </details>
      )}
      {codes.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600, color: '#555' }}>Zermelo-vakcodes koppelen aan vakken (optioneel)</summary>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8, marginTop: 8 }}>
            {codes.map(c => (
              <label key={c} style={{ fontSize: 13 }}><b>{c}</b>
                <input style={{ ...veld, width: '100%', marginTop: 3 }} defaultValue={cfg.vak_map?.[c] ?? ''} placeholder="automatisch"
                  onBlur={e => { const m = { ...(cfg.vak_map ?? {}) }; e.target.value.trim() ? (m[c] = e.target.value.trim()) : delete m[c]; bewaar({ vak_map: m }) }} />
              </label>
            ))}
          </div>
        </details>
      )}
      {melding && <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: melding.goed ? '#065F46' : '#C0392B' }}>{melding.tekst}</p>}
    </div>
  )
}
