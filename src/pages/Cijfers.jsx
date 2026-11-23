import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { klasTekst } from '../lib/leerling'
import AppBar from '../components/AppBar'
import Icoon from '../components/Icoon'
import { P } from '../lib/pagina'
import { V } from '../lib/venster'

// Cijfers (uit de weekplanning-app): docenten en coaches voeren cijfers in,
// met onderwerp, PTA-markering en weging. Per leerling gegroepeerd, met het
// gewogen gemiddelde per vak.

const getal = (c) => {
  const n = Number(String(c ?? '').replace(',', '.'))
  return Number.isFinite(n) && String(c ?? '').trim() !== '' ? n : null
}

export default function Cijfers() {
  const { heeftRecht } = useAuth()
  const magInvoeren = heeftRecht('cijfers')
  const [leerlingen, setLeerlingen] = useState([])
  const [vakkenSchool, setVakkenSchool] = useState([])
  const [cijfers, setCijfers] = useState([])
  const [geladen, setGeladen] = useState(false)
  const [zoek, setZoek] = useState('')
  const [vakFilter, setVakFilter] = useState('')
  const [bewerk, setBewerk] = useState(null)   // null | {} (nieuw) | cijfer
  const [n, setN] = useState(0)

  useEffect(() => {
    Promise.all([
      supabase.from('students').select('id, name, klass, year, onderwijssoort, vakken').order('name'),
      supabase.from('school_subjects').select('code').eq('enabled', true).order('code'),
      supabase.from('cijfers').select('*').order('created_at', { ascending: false }),
    ]).then(([s, v, c]) => {
      setLeerlingen(s.data ?? [])
      setVakkenSchool((v.data ?? []).map(x => x.code))
      setCijfers(c.data ?? [])
      setGeladen(true)
    })
  }, [n])

  const perId = useMemo(() => Object.fromEntries(leerlingen.map(s => [s.id, s])), [leerlingen])
  const alleVakken = useMemo(() => [...new Set([...vakkenSchool, ...cijfers.map(c => c.vak)])].sort(), [vakkenSchool, cijfers])

  const groepen = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    const g = {}
    for (const c of cijfers) {
      const s = perId[c.student_id]
      if (!s) continue
      if (vakFilter && c.vak !== vakFilter) continue
      if (q && !s.name.toLowerCase().includes(q) && !(s.klass ?? '').toLowerCase().includes(q)) continue
      ;(g[c.student_id] ??= []).push(c)
    }
    return Object.entries(g).sort(([a], [b]) => perId[a].name.localeCompare(perId[b].name, 'nl'))
  }, [cijfers, perId, zoek, vakFilter])

  async function verwijder(c) {
    if (!window.confirm(`Cijfer ${c.cijfer ?? ''} voor ${c.vak} van ${perId[c.student_id]?.name} verwijderen?`)) return
    await supabase.from('cijfers').delete().eq('id', c.id)
    setN(x => x + 1)
  }

  return (
    <div style={P.page}>
      <AppBar product="plan_it" backTo="/" />
      <div style={P.inhoud}>
        <div style={P.kopRij}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={P.titel}>Cijfers</h1>
            <p style={P.sub}>Ingevoerd door docenten en coaches, per leerling</p>
          </div>
          <input style={P.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek leerling of klas…" aria-label="Zoek leerling" />
          <select style={P.input} value={vakFilter} onChange={e => setVakFilter(e.target.value)} aria-label="Vak">
            <option value="">Alle vakken</option>
            {alleVakken.map(v => <option key={v} value={v}>{v}</option>)}
          </select>
          {magInvoeren && <button style={P.knopBlauw} onClick={() => setBewerk({})}>+ Cijfer invoeren</button>}
        </div>

        {!geladen && <p style={P.leeg}>Laden…</p>}
        {geladen && groepen.length === 0 && (
          <div style={P.kaart}><p style={P.leeg}>{cijfers.length ? 'Geen cijfers gevonden met deze filters.' : 'Nog geen cijfers ingevoerd.'}</p></div>
        )}

        {groepen.map(([sid, lijst]) => {
          const s = perId[sid]
          const perVak = {}
          lijst.forEach(c => { (perVak[c.vak] ??= []).push(c) })
          return (
            <div key={sid} style={P.kaart}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
                <h2 style={{ ...P.kaartTitel, margin: 0 }}>{s.name}</h2>
                {klasTekst(s) && <span style={P.chip}>{klasTekst(s)}</span>}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {Object.entries(perVak).sort().map(([vak, cs]) => {
                  const met = cs.filter(c => getal(c.cijfer) !== null)
                  const w = met.reduce((t, c) => t + Number(c.weging || 1), 0)
                  const gem = w ? met.reduce((t, c) => t + getal(c.cijfer) * Number(c.weging || 1), 0) / w : null
                  return (
                    <span key={vak} style={{ ...P.chip, background: '#E5EFF6', color: '#226A95' }}>
                      {vak}{gem !== null ? ` · gem. ${gem.toFixed(1).replace('.', ',')}` : ''}
                    </span>
                  )
                })}
              </div>
              <table style={P.tabel}>
                <thead>
                  <tr>
                    <th style={P.th}>Vak</th><th style={P.th}>Cijfer</th><th style={P.th}>Onderwerp</th>
                    <th style={P.th}>Weging</th><th style={P.th}>Door</th><th style={P.th}>Datum</th>
                    {magInvoeren && <th style={P.th} />}
                  </tr>
                </thead>
                <tbody>
                  {lijst.map(c => (
                    <tr key={c.id}>
                      <td style={{ ...P.td, fontWeight: 600 }}>{c.vak}{c.pta && <span style={{ ...P.chip, marginLeft: 6, background: '#FFF3CD', color: '#856404' }}>PTA</span>}</td>
                      <td style={{ ...P.td, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{c.cijfer ?? '–'}</td>
                      <td style={P.td}>{c.onderwerp ?? ''}</td>
                      <td style={P.td}>{c.weging != null ? String(c.weging).replace('.', ',') : ''}</td>
                      <td style={{ ...P.td, color: '#77756F' }}>{c.ingevoerd_door_naam ?? ''}</td>
                      <td style={{ ...P.td, color: '#77756F', whiteSpace: 'nowrap' }}>{new Date(c.created_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</td>
                      {magInvoeren && (
                        <td style={{ ...P.td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                          <button style={{ ...P.knop, padding: '4px 10px' }} onClick={() => setBewerk(c)} aria-label="Aanpassen">✎</button>{' '}
                          <button style={{ ...P.knop, padding: '4px 10px' }} onClick={() => verwijder(c)} aria-label="Verwijderen">✕</button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        })}
      </div>

      {bewerk && (
        <CijferModal cijfer={bewerk} leerlingen={leerlingen} vakkenSchool={vakkenSchool}
          onClose={() => setBewerk(null)} onKlaar={() => { setBewerk(null); setN(x => x + 1) }} />
      )}
    </div>
  )
}

function CijferModal({ cijfer, leerlingen, vakkenSchool, onClose, onKlaar }) {
  const nieuw = !cijfer.id
  const [stu, setStu] = useState(cijfer.student_id ?? '')
  const [zoek, setZoek] = useState('')
  const [vak, setVak] = useState(cijfer.vak ?? '')
  const [waarde, setWaarde] = useState(cijfer.cijfer ?? '')
  const [onderwerp, setOnderwerp] = useState(cijfer.onderwerp ?? '')
  const [pta, setPta] = useState(!!cijfer.pta)
  const [weging, setWeging] = useState(cijfer.weging != null ? String(cijfer.weging) : '1')
  const [fout, setFout] = useState(null)
  const [bezig, setBezig] = useState(false)

  const leerling = leerlingen.find(s => s.id === stu)
  const vakken = leerling?.vakken?.length ? leerling.vakken : vakkenSchool
  const lijst = leerlingen.filter(s => !zoek.trim() || s.name.toLowerCase().includes(zoek.toLowerCase()) || (s.klass ?? '').toLowerCase().includes(zoek.toLowerCase()))

  async function bewaar() {
    if (!stu) return setFout('Kies een leerling.')
    if (!vak) return setFout('Kies een vak.')
    const w = Number(String(weging).replace(',', '.'))
    if (!Number.isFinite(w) || w <= 0) return setFout('Vul een geldige weging in.')
    setBezig(true); setFout(null)
    const rij = { student_id: stu, vak, cijfer: String(waarde).trim() || null, onderwerp: onderwerp.trim() || null, pta, weging: w }
    const { error } = nieuw
      ? await supabase.from('cijfers').insert(rij)
      : await supabase.from('cijfers').update(rij).eq('id', cijfer.id)
    setBezig(false)
    if (error) return setFout(error.message)
    onKlaar()
  }

  return (
    <div style={V.overlay} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ ...V.modal, maxWidth: 480 }} role="dialog" aria-label={nieuw ? 'Cijfer invoeren' : 'Cijfer aanpassen'}>
        <div style={V.kop}>
          <div style={V.titel}>{nieuw ? 'Cijfer invoeren' : 'Cijfer aanpassen'}</div>
          <button style={V.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>
        <div style={V.body}>
          <span style={V.label}>Leerling</span>
          {nieuw ? (
            <>
              <input style={V.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek op naam of klas…" autoFocus />
              <select style={V.input} size={5} value={stu} onChange={e => setStu(e.target.value)}>
                {lijst.map(s => <option key={s.id} value={s.id}>{s.name}{s.klass ? ` · ${s.klass}` : ''}</option>)}
              </select>
            </>
          ) : <div style={{ fontWeight: 700 }}>{leerling?.name}</div>}
          <div style={V.rij}>
            <label style={{ ...V.veld, flex: 1 }}><span style={V.label}>Vak</span>
              <select style={V.input} value={vak} onChange={e => setVak(e.target.value)}>
                <option value="">— Kies vak —</option>
                {[...new Set([...vakken, ...(vak ? [vak] : [])])].map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <label style={{ ...V.veld, width: 110 }}><span style={V.label}>Cijfer</span>
              <input style={V.input} value={waarde} maxLength={10} onChange={e => setWaarde(e.target.value)} placeholder="7,5" />
            </label>
            <label style={{ ...V.veld, width: 90 }}><span style={V.label}>Weging</span>
              <input style={V.input} value={weging} onChange={e => setWeging(e.target.value)} inputMode="decimal" />
            </label>
          </div>
          <label style={V.veld}><span style={V.label}>Onderwerp</span>
            <input style={V.input} value={onderwerp} maxLength={200} onChange={e => setOnderwerp(e.target.value)} placeholder="Bijvoorbeeld: Hoofdstuk 3" />
          </label>
          <label style={V.vink}>
            <input type="checkbox" checked={pta} onChange={e => setPta(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
            Dit is een PTA-toets
          </label>
          {fout && <p style={V.fout}>{fout}</p>}
        </div>
        <div style={V.voetBalk}>
          <span style={V.samenvatting} />
          <button style={V.annuleer} onClick={onClose} disabled={bezig}>Annuleren</button>
          <button style={V.toepassen} onClick={bewaar} disabled={bezig}>{bezig ? 'Bezig…' : 'Opslaan'}</button>
        </div>
      </div>
    </div>
  )
}
