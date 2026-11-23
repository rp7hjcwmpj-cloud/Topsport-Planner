import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/**
 * Aantal plekken in het toetslokaal (Instellingen → School).
 * Per lesuur kunnen er niet meer toetsen worden gepland dan er plekken zijn;
 * de database bewaakt dat. Leeg laten = geen maximum.
 */
export default function ToetslokaalInstelling({ schoolId }) {
  const [plekken, setPlekken] = useState(null)   // opgeslagen waarde
  const [veld, setVeld]       = useState('')
  const [bezig, setBezig]     = useState(false)
  const [melding, setMelding] = useState(null)   // { goed, tekst }

  useEffect(() => {
    if (!schoolId) return
    supabase.from('toetslokaal').select('plekken').eq('school_id', schoolId).maybeSingle()
      .then(({ data }) => { setPlekken(data?.plekken ?? null); setVeld(data?.plekken ? String(data.plekken) : '') })
  }, [schoolId])

  async function bewaar() {
    setMelding(null)
    const n = veld.trim() === '' ? null : Number(veld)
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 500)) {
      setMelding({ goed: false, tekst: 'Vul een aantal in tussen 1 en 500, of laat het leeg.' }); return
    }
    setBezig(true)
    const { error } = await supabase.from('toetslokaal')
      .upsert({ school_id: schoolId, plekken: n, updated_at: new Date().toISOString() }, { onConflict: 'school_id' })
    setBezig(false)
    if (error) { setMelding({ goed: false, tekst: 'Opslaan is niet gelukt. Probeer het opnieuw.' }); return }
    setPlekken(n)
    setMelding({ goed: true, tekst: n ? `Het toetslokaal heeft nu ${n} plekken.` : 'Er is geen maximum meer ingesteld.' })
  }

  const ongewijzigd = veld.trim() === (plekken ? String(plekken) : '')
  return (
    <div>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: '#77756F' }}>
        Hoeveel leerlingen kunnen er tegelijk een toets maken? Per lesuur kunnen er niet meer toetsen worden
        gepland dan er plekken zijn. Laat het leeg als er geen maximum is.
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <label htmlFor="toetslokaal-plekken" style={{ fontSize: 14, fontWeight: 600, color: '#333' }}>Aantal plekken</label>
        <input id="toetslokaal-plekken" type="number" min={1} max={500} value={veld} placeholder="geen maximum"
          onChange={e => setVeld(e.target.value)}
          style={{ width: 140, padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit' }} />
        <button type="button" onClick={bewaar} disabled={bezig || ongewijzigd}
          style={{
            padding: '8px 18px', borderRadius: 8, border: 'none', background: '#2D82B5', color: '#fff',
            fontSize: 14, fontWeight: 600, fontFamily: 'inherit',
            cursor: bezig || ongewijzigd ? 'not-allowed' : 'pointer', opacity: bezig || ongewijzigd ? 0.5 : 1,
          }}>
          {bezig ? 'Opslaan…' : 'Opslaan'}
        </button>
      </div>
      {melding && (
        <p style={{ margin: '10px 0 0', fontSize: 13, fontWeight: 600, color: melding.goed ? '#065F46' : '#C0392B' }}>{melding.tekst}</p>
      )}
    </div>
  )
}
