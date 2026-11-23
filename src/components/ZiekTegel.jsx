import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { formatDate, addDays } from '../lib/slots'
import { klasTekst } from '../lib/leerling'
import { leesToetsNotitie } from '../lib/toets'
import { datumKort } from '../lib/verlof'
import Icoon from './Icoon'
import { V } from '../lib/venster'

// Ziekmeldingen (uit de weekplanning-app). Een melding geldt voor hele dagen
// (van t/m tot); het rooster zelf blijft ongewijzigd. Toetsen die tijdens de
// ziekte gepland staan, worden als waarschuwing getoond.

function volgendeSchooldag(ds) {
  const d = new Date(`${ds}T12:00:00`)
  do { d.setDate(d.getDate() + 1) } while (d.getDay() === 0 || d.getDay() === 6)
  return formatDate(d)
}

const uurNr = (s) => Number(String(s).slice(1))

export default function ZiekTegel({ leerlingen, breed, navigate, ververs, onGewijzigd }) {
  const { heeftRecht } = useAuth()
  const magMelden = heeftRecht('ziek_melden')
  const vandaag = formatDate(new Date())
  const [meldingen, setMeldingen] = useState([])
  const [toetsen, setToetsen] = useState([])
  const [geladen, setGeladen] = useState(false)
  const [toonModal, setToonModal] = useState(false)
  const [n, setN] = useState(0)

  useEffect(() => {
    let actief = true
    supabase.from('ziekmeldingen').select('*').order('van').then(async ({ data }) => {
      const lopend = (data ?? []).filter(z => (z.tot ?? z.van) >= vandaag)
      // Toetsen tijdens de ziekte (vanaf vandaag)
      const ids = [...new Set(lopend.map(z => z.student_id))]
      const eind = lopend.reduce((m, z) => ((z.tot ?? z.van) > m ? (z.tot ?? z.van) : m), vandaag)
      let t = []
      if (ids.length) {
        const r = await supabase.from('schedule_entries').select('student_id, date, slot_id, note')
          .in('student_id', ids).eq('color', 'yellow').gte('date', vandaag).lte('date', eind)
        t = r.data ?? []
      }
      if (!actief) return
      setMeldingen(lopend)
      setToetsen(t)
      setGeladen(true)
    })
    return () => { actief = false }
  }, [vandaag, ververs, n])

  const naam = useMemo(() => Object.fromEntries(leerlingen.map(s => [s.id, s])), [leerlingen])
  const zichtbaar = meldingen.filter(z => naam[z.student_id])
    .sort((a, b) => a.van.localeCompare(b.van) || (naam[a.student_id]?.name ?? '').localeCompare(naam[b.student_id]?.name ?? '', 'nl'))
  const nu = zichtbaar.filter(z => z.van <= vandaag)
  const later = zichtbaar.filter(z => z.van > vandaag)

  const herlaad = () => { setN(x => x + 1); onGewijzigd?.() }

  async function verlengen(z) {
    await supabase.from('ziekmeldingen').update({ tot: volgendeSchooldag(z.tot ?? z.van) }).eq('id', z.id)
    herlaad()
  }
  async function beter(z) {
    const s = naam[z.student_id]?.name ?? 'De leerling'
    const tekst = z.van < vandaag ? 'De ziekmelding loopt dan tot en met gisteren.' : 'De ziekmelding wordt verwijderd.'
    if (!window.confirm(`${s} beter melden? ${tekst}`)) return
    if (z.van < vandaag) {
      await supabase.from('ziekmeldingen').update({ tot: formatDate(addDays(new Date(), -1)), beter_op: new Date().toISOString() }).eq('id', z.id)
    } else {
      await supabase.from('ziekmeldingen').delete().eq('id', z.id)
    }
    herlaad()
  }

  const periode = (z) => {
    const tot = z.tot ?? z.van
    if (z.van === tot) return z.van === vandaag ? 'Vandaag' : datumKort(z.van)
    return `${z.van === vandaag ? 'Vandaag' : z.van < vandaag ? `Sinds ${datumKort(z.van)}` : datumKort(z.van)} t/m ${datumKort(tot)}`
  }

  const rij = (z) => {
    const s = naam[z.student_id]
    const conflict = toetsen.filter(t => t.student_id === z.student_id && t.date >= z.van && t.date <= (z.tot ?? z.van))
    const perDag = {}
    conflict.forEach(t => { (perDag[t.date] ??= []).push(t) })
    return (
      <div key={z.id} className="pn-r" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="pn-nm" style={{ textAlign: 'left', flex: 1, minWidth: 0 }}
            onClick={() => navigate(`/week?leerling=${z.student_id}`)} title={`Bekijk de planning van ${s?.name}`}>
            {s?.name ?? 'Leerling'}{klasTekst(s) ? <small style={{ display: 'inline', marginLeft: 6 }}>{klasTekst(s)}</small> : null}
            <small>{periode(z)}{z.toelichting ? ` · ${z.toelichting}` : ''}</small>
          </button>
          {z.van <= vandaag && <span className="pn-chip c-or">ZIEK</span>}
        </div>
        {(z.gemeld_door_naam || z.gemeld_op) && (
          <small style={{ color: '#A8A59F', fontSize: 11.5 }}>
            Gemeld{z.gemeld_door_naam ? ` door ${z.gemeld_door_naam}` : ''}{z.gemeld_op ? ` op ${new Date(z.gemeld_op).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
          </small>
        )}
        {Object.entries(perDag).map(([dag, ts]) => {
          const info = leesToetsNotitie(ts[0].note)
          return (
            <span key={dag} className="pn-chip c-am" style={{ alignSelf: 'flex-start', whiteSpace: 'normal' }}>
              ⚠ Toets {info?.vak ?? ''} · {datumKort(dag)} uur {ts.map(t => uurNr(t.slot_id)).sort((a, b) => a - b).join(', ')} — herplannen in de planner
            </span>
          )
        })}
        {magMelden && (
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" style={V.annuleer} onClick={() => verlengen(z)} title="Ook de volgende schooldag ziek">+1 dag</button>
            <button type="button" style={{ ...V.annuleer, color: '#065F46', borderColor: '#A7E3C4' }} onClick={() => beter(z)}>✓ Beter gemeld</button>
          </div>
        )}
      </div>
    )
  }

  return (
    <article className={`pn-tile t-afm${breed ? ' breed' : ''}`} aria-label="Ziekmeldingen">
      <div className="pn-th">
        <span className="pn-ic"><Icoon naam="afmelding" kleur="currentColor" size={18} /></span>
        <div className="pn-grow">
          <h2>Ziek</h2>
          <p>{!geladen ? 'Laden…' : nu.length ? `${nu.length} ziek vandaag` : 'Niemand ziek gemeld'}</p>
        </div>
        {nu.length > 0 && <span className="pn-num">{nu.length}</span>}
        {magMelden && (
          <button type="button" className="pn-plus" onClick={() => setToonModal(true)} title="Leerling ziek melden" aria-label="Leerling ziek melden">
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="pn-rows pn-scroll">
        {nu.map(rij)}
        {later.length > 0 && <div className="pn-lbl">Komende dagen</div>}
        {later.map(rij)}
        {geladen && zichtbaar.length === 0 && <p className="pn-empty">Niemand ziek gemeld.</p>}
      </div>
      {toonModal && (
        <ZiekModal leerlingen={leerlingen} meldingen={meldingen}
          onClose={() => setToonModal(false)} onKlaar={() => { setToonModal(false); herlaad() }} />
      )}
    </article>
  )
}

export function ZiekModal({ leerlingen, meldingen, leerlingId, onClose, onKlaar }) {
  const vandaag = formatDate(new Date())
  const [zoek, setZoek] = useState('')
  const [stu, setStu] = useState(leerlingId ?? '')
  const [van, setVan] = useState(vandaag)
  const [tot, setTot] = useState(vandaag)
  const [toel, setToel] = useState('')
  const [fout, setFout] = useState(null)
  const [bezig, setBezig] = useState(false)

  const lijst = leerlingen
    .filter(s => !zoek.trim() || s.name.toLowerCase().includes(zoek.toLowerCase()) || (s.klass ?? '').toLowerCase().includes(zoek.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'nl'))

  async function bewaar() {
    if (!stu) return setFout('Kies een leerling.')
    if (!van) return setFout('Kies de eerste ziektedag.')
    const eind = tot || van
    if (eind < van) return setFout('"Tot en met" ligt vóór de eerste ziektedag.')
    setBezig(true); setFout(null)
    // Een overlappende melding van dezelfde leerling samenvoegen
    const oud = (meldingen ?? []).find(z => z.student_id === stu && van <= (z.tot ?? z.van) && eind >= z.van)
    const { error } = oud
      ? await supabase.from('ziekmeldingen').update({
          van: van < oud.van ? van : oud.van,
          tot: eind > (oud.tot ?? oud.van) ? eind : (oud.tot ?? oud.van),
          ...(toel.trim() ? { toelichting: toel.trim() } : {}),
        }).eq('id', oud.id)
      : await supabase.from('ziekmeldingen').insert({ student_id: stu, van, tot: eind, toelichting: toel.trim() || null })
    setBezig(false)
    if (error) return setFout(error.message)
    onKlaar()
  }

  return (
    <div style={V.overlay} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ ...V.modal, maxWidth: 460 }} role="dialog" aria-label="Leerling ziek melden">
        <div style={V.kop}>
          <div>
            <div style={V.titel}>Ziek melden</div>
            <div style={V.sub}>Geldt voor hele dagen; de planning blijft staan.</div>
          </div>
          <button style={V.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>
        <div style={V.body}>
          {!leerlingId && (
            <>
              <span style={V.label}>Leerling</span>
              <input style={V.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek op naam of klas…" autoFocus />
              <select style={V.input} size={6} value={stu} onChange={e => setStu(e.target.value)}>
                {lijst.map(s => <option key={s.id} value={s.id}>{s.name}{s.klass ? ` · ${s.klass}` : ''}</option>)}
              </select>
            </>
          )}
          <div style={V.rij}>
            <label style={{ ...V.veld, flex: 1 }}><span style={V.label}>Eerste ziektedag</span>
              <input type="date" style={V.input} value={van} onChange={e => { setVan(e.target.value); if (tot < e.target.value) setTot(e.target.value) }} /></label>
            <label style={{ ...V.veld, flex: 1 }}><span style={V.label}>Tot en met</span>
              <input type="date" style={V.input} value={tot} min={van} onChange={e => setTot(e.target.value)} /></label>
          </div>
          <label style={V.veld}><span style={V.label}>Toelichting (optioneel)</span>
            <input style={V.input} value={toel} maxLength={200} onChange={e => setToel(e.target.value)} placeholder="Bijvoorbeeld: griep" /></label>
          {fout && <p style={V.fout}>{fout}</p>}
        </div>
        <div style={V.voetBalk}>
          <span style={V.samenvatting} />
          <button style={V.annuleer} onClick={onClose} disabled={bezig}>Annuleren</button>
          <button style={V.toepassen} onClick={bewaar} disabled={bezig}>{bezig ? 'Bezig…' : 'Ziek melden'}</button>
        </div>
      </div>
    </div>
  )
}
