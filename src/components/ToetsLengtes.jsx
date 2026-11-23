import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/**
 * Toetsen (Instellingen → School): welke toetslengtes de school gebruikt,
 * bijvoorbeeld "50 min toets". In het toetsvenster van de planner kies je bij
 * Duur uit deze lijst. Toevoegen en verwijderen wordt direct opgeslagen.
 */
export default function ToetsLengtes({ schoolId }) {
  const [lijst, setLijst]     = useState([])
  const [nieuw, setNieuw]     = useState(false)   // het invulregeltje staat open
  const [naam, setNaam]       = useState('')
  const [minuten, setMinuten] = useState('')
  const [bezig, setBezig]     = useState(false)
  const [fout, setFout]       = useState(null)

  const laad = () =>
    supabase.from('toets_lengtes').select('id, naam, minuten').eq('school_id', schoolId).order('minuten').order('naam')
      .then(({ data }) => setLijst(data ?? []))
  useEffect(() => { if (schoolId) laad() }, [schoolId])   // eslint-disable-line react-hooks/exhaustive-deps

  async function voegToe(e) {
    e.preventDefault()
    const n = Number(minuten)
    if (!Number.isInteger(n) || n < 5 || n > 480) { setFout('Vul een duur in tussen 5 en 480 minuten.'); return }
    setBezig(true); setFout(null)
    const { error } = await supabase.from('toets_lengtes')
      .insert({ school_id: schoolId, naam: naam.trim() || `${n} min toets`, minuten: n })
    setBezig(false)
    if (error) { setFout('Toevoegen is niet gelukt. Probeer het opnieuw.'); return }
    setNaam(''); setMinuten(''); setNieuw(false)
    laad()
  }

  async function verwijder(rij) {
    setFout(null)
    const { error } = await supabase.from('toets_lengtes').delete().eq('id', rij.id)
    if (error) { setFout('Verwijderen is niet gelukt. Probeer het opnieuw.'); return }
    laad()
  }

  return (
    <div>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: '#77756F' }}>
        De toetslengtes waaruit je kiest als je in de planner een toets inplant. Toetsen die al zijn ingepland
        veranderen niet als je hier een lengte verwijdert.
      </p>

      {lijst.length === 0 && !nieuw && (
        <p style={{ margin: '0 0 12px', fontSize: 13.5, color: '#666' }}>Nog geen toetsen ingesteld. Voeg er een toe met het plusje.</p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
        {lijst.map(rij => (
          <div key={rij.id} style={S.rij}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#1E1F22' }}>{rij.naam}</span>
            <span style={{ fontSize: 13, color: '#777', marginLeft: 'auto' }}>{rij.minuten} minuten</span>
            <button type="button" onClick={() => verwijder(rij)} style={S.weg} aria-label={`${rij.naam} verwijderen`} title="Verwijderen">×</button>
          </div>
        ))}
      </div>

      {nieuw ? (
        <form onSubmit={voegToe} style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <label style={S.veld}>
            <span style={S.label}>Naam</span>
            <input style={{ ...S.input, width: 220 }} value={naam} onChange={e => setNaam(e.target.value)}
              placeholder="Bijvoorbeeld: 50 min toets" maxLength={60} autoFocus />
          </label>
          <label style={S.veld}>
            <span style={S.label}>Duur in minuten</span>
            <input style={{ ...S.input, width: 130 }} type="number" min={5} max={480} value={minuten}
              onChange={e => setMinuten(e.target.value)} placeholder="50" required />
          </label>
          <button type="submit" disabled={bezig} style={S.knop}>{bezig ? 'Toevoegen…' : 'Toevoegen'}</button>
          <button type="button" onClick={() => { setNieuw(false); setFout(null) }} style={S.annuleer}>Annuleren</button>
        </form>
      ) : (
        <button type="button" onClick={() => setNieuw(true)} style={S.plus} aria-label="Toets toevoegen" title="Toets toevoegen">+</button>
      )}

      {fout && <p style={{ margin: '10px 0 0', fontSize: 13, fontWeight: 600, color: '#C0392B' }}>{fout}</p>}
    </div>
  )
}

const S = {
  rij: {
    display: 'flex', alignItems: 'center', gap: 12, padding: '9px 12px', maxWidth: 460,
    border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
  },
  weg: {
    width: 26, height: 26, borderRadius: 6, border: 'none', background: 'none', color: '#C0392B',
    fontSize: 20, lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit', padding: 0,
  },
  veld: { display: 'flex', flexDirection: 'column', gap: 4 },
  label: { fontSize: 12, fontWeight: 700, color: '#666' },
  input: { padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' },
  knop: {
    padding: '8px 18px', borderRadius: 8, border: 'none', background: '#2D82B5', color: '#fff',
    fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
  },
  annuleer: {
    padding: '8px 14px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
  },
  plus: {
    width: 38, height: 38, borderRadius: 10, border: '1.5px dashed #2D82B5', background: '#F4F8FB', color: '#2D82B5',
    fontSize: 24, lineHeight: 1, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', padding: '0 0 3px',
  },
}
