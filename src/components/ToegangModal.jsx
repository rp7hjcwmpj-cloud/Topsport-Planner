import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { klasTekst } from '../lib/leerling'
import Icoon from './Icoon'


/**
 * Welke klassen en leerlingen mag deze coach, coördinator of docent zien?
 * (Instellingen → Rollen.) Klassen kies je met een klik; losse leerlingen zoek
 * je op naam. Zonder koppeling ziet iemand geen leerlingen.
 */
export default function ToegangModal({ schoolId, persoon, onClose }) {
  const [leerlingen, setLeerlingen] = useState([])
  const [bestaand, setBestaand]   = useState([])              // rijen in de database
  const [klassen, setKlassen]     = useState(() => new Set())
  const [losse, setLosse]         = useState(() => new Set())
  const [zoek, setZoek]           = useState('')
  const [laden, setLaden]         = useState(true)
  const [bezig, setBezig]         = useState(false)
  const [fout, setFout]           = useState(null)

  useEffect(() => {
    Promise.all([
      supabase.from('students').select('id, name, onderwijssoort, klass, year')
        .eq('school_id', schoolId).order('name'),
      supabase.from('begeleider_toegang').select('id, klass, student_id')
        .eq('school_id', schoolId).eq('user_id', persoon.user_id),
    ]).then(([{ data: stu }, { data: rijen }]) => {
      setLeerlingen(stu ?? [])
      setBestaand(rijen ?? [])
      setKlassen(new Set((rijen ?? []).map(r => r.klass).filter(Boolean)))
      setLosse(new Set((rijen ?? []).map(r => r.student_id).filter(Boolean)))
      setLaden(false)
    })
  }, [schoolId, persoon.user_id])

  // Alle klassen van de school, plus eerder gekoppelde klassen die nu geen leerlingen meer hebben
  const alleKlassen = [...new Set([...leerlingen.map(s => s.klass).filter(Boolean), ...klassen])]
    .sort((a, b) => a.localeCompare(b, 'nl', { numeric: true }))
  const wisselKlas = (k) => setKlassen(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  const wisselLeerling = (id) => setLosse(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const gevonden = zoek.trim()
    ? leerlingen.filter(s => s.name.toLowerCase().includes(zoek.toLowerCase()) && !losse.has(s.id)).slice(0, 8)
    : []
  const gekozenLeerlingen = leerlingen.filter(s => losse.has(s.id))
  const aantalZichtbaar = leerlingen.filter(s => losse.has(s.id) || (s.klass && klassen.has(s.klass))).length

  async function bewaar() {
    setBezig(true); setFout(null)
    const weg = bestaand.filter(r => (r.klass && !klassen.has(r.klass)) || (r.student_id && !losse.has(r.student_id))).map(r => r.id)
    const nieuw = [
      ...[...klassen].filter(k => !bestaand.some(r => r.klass === k)).map(k => ({ klass: k })),
      ...[...losse].filter(id => !bestaand.some(r => r.student_id === id)).map(id => ({ student_id: id })),
    ].map(r => ({ ...r, school_id: schoolId, user_id: persoon.user_id }))

    let error = null
    if (weg.length) ({ error } = await supabase.from('begeleider_toegang').delete().in('id', weg))
    if (!error && nieuw.length) ({ error } = await supabase.from('begeleider_toegang').insert(nieuw))
    setBezig(false)
    if (error) { setFout('Opslaan is niet gelukt. Probeer het opnieuw.'); return }
    onClose(true)
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose(false)}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.kop}>
          <div>
            <div style={S.titel}><Icoon naam="leerlingen" /> Klassen en leerlingen</div>
            <div style={S.sub}>
              Wat mag {persoon.naam || persoon.email}{persoon.functieNaam ? ` (${persoon.functieNaam.toLowerCase()})` : ''} zien?
            </div>
          </div>
          <button style={S.sluit} onClick={() => onClose(false)} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        <div style={S.body}>
          {laden ? <p style={S.grijs}>Laden…</p> : (
            <>
              <span style={S.label}>Klassen</span>
              {alleKlassen.length === 0 && <p style={S.grijs}>Er zijn nog geen klassen ingevuld bij de leerlingen.</p>}
              <div style={S.chips}>
                {alleKlassen.map(k => (
                  <button key={k} type="button" onClick={() => wisselKlas(k)} aria-pressed={klassen.has(k)}
                    style={{ ...S.chip, ...(klassen.has(k) ? S.chipAan : {}) }}>
                    {klassen.has(k) && <Icoon naam="vink" size={13} />} {k}
                    <span style={S.aantal}>{leerlingen.filter(s => s.klass === k).length}</span>
                  </button>
                ))}
              </div>

              <span style={S.label}>Losse leerlingen</span>
              <input style={S.input} value={zoek} onChange={e => setZoek(e.target.value)}
                placeholder="Zoek een leerling op naam om toe te voegen…" aria-label="Zoek leerling" />
              {gevonden.length > 0 && (
                <div style={S.lijst}>
                  {gevonden.map(s => (
                    <button key={s.id} type="button" style={S.regel} onClick={() => { wisselLeerling(s.id); setZoek('') }}>
                      <strong>{s.name}</strong>{klasTekst(s) && <span style={S.klein}> · {klasTekst(s)}</span>}
                    </button>
                  ))}
                </div>
              )}
              {zoek.trim() && gevonden.length === 0 && <p style={S.grijs}>Geen leerling gevonden.</p>}
              <div style={S.chips}>
                {gekozenLeerlingen.map(s => (
                  <span key={s.id} style={{ ...S.chip, ...S.chipAan, cursor: 'default' }}>
                    {s.name}
                    <button type="button" style={S.weg} onClick={() => wisselLeerling(s.id)}
                      title="Leerling ontkoppelen" aria-label={`${s.name} ontkoppelen`}><Icoon naam="sluit" size={12} /></button>
                  </span>
                ))}
              </div>

              <p style={aantalZichtbaar === 0 ? S.waarschuwing : S.samenvatting}>
                {aantalZichtbaar === 0
                  ? 'Er is niets gekoppeld: deze persoon ziet geen leerlingen.'
                  : `Deze persoon ziet ${aantalZichtbaar} van de ${leerlingen.length} leerlingen.`}
              </p>
              {persoon.rechten?.includes('leerlingen_beheren') && (
                <p style={S.grijs}>
                  Deze functie mag leerlingen beheren en ziet in Leerlingen de hele school. De koppeling bepaalt wat
                  hij of zij ziet in het dashboard, de planners en Coachgesprek.
                </p>
              )}
            </>
          )}
          {fout && <p style={S.fout}>{fout}</p>}
        </div>

        <div style={S.voet}>
          <button style={S.annuleer} onClick={() => onClose(false)} disabled={bezig}>Annuleren</button>
          <button style={S.bewaar} onClick={bewaar} disabled={bezig || laden}>{bezig ? 'Opslaan…' : 'Opslaan'}</button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 540,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  kop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '18px 22px 12px', borderBottom: '1px solid #EDEBE7' },
  titel: { fontSize: 17, fontWeight: 800, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 4 },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  body: { padding: '14px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 },
  label: { fontSize: 12, fontWeight: 700, color: '#666', marginTop: 4 },
  grijs: { fontSize: 12.5, color: '#77756F', margin: 0 },
  klein: { fontSize: 12, color: '#77756F', fontWeight: 400 },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chip: {
    display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 100,
    border: '1.5px solid #E7E4DE', background: '#fff', fontSize: 13, fontWeight: 700, color: '#444',
    cursor: 'pointer', fontFamily: 'inherit',
  },
  chipAan: { borderColor: '#2D82B5', background: '#E5EFF6', color: '#2D82B5' },
  aantal: { fontSize: 11, fontWeight: 600, color: '#A8A59F' },
  weg: { border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#2D82B5' },
  input: {
    padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', outline: 'none', background: '#fff', width: '100%', boxSizing: 'border-box',
  },
  lijst: { border: '1.5px solid #E7E4DE', borderRadius: 10, display: 'flex', flexDirection: 'column' },
  regel: {
    textAlign: 'left', border: 'none', borderBottom: '1px solid #EDEBE7', background: 'none', padding: '7px 10px',
    fontSize: 13.5, fontFamily: 'inherit', cursor: 'pointer', color: '#1E1F22',
  },
  samenvatting: { fontSize: 13, fontWeight: 700, color: '#065F46', background: '#D1FAE5', borderRadius: 8, padding: '8px 10px', margin: '4px 0 0' },
  waarschuwing: { fontSize: 13, fontWeight: 700, color: '#92400E', background: '#FEF3C7', borderRadius: 8, padding: '8px 10px', margin: '4px 0 0' },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  voet: { display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 22px 16px', borderTop: '1px solid #EDEBE7' },
  annuleer: {
    padding: '8px 16px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
    fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  bewaar: {
    padding: '8px 20px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
