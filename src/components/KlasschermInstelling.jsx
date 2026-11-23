import { useEffect, useState } from 'react'
import { api } from '../lib/supabase'

const knop = (uit) => ({
  padding: '8px 18px', borderRadius: 8, border: 'none', background: '#2D82B5', color: '#fff',
  fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: uit ? 'not-allowed' : 'pointer', opacity: uit ? 0.5 : 1,
})

/**
 * Code voor het klasscherm (uit de weekplanning-app). Op het inlogscherm kies
 * je "Klasscherm" en vul je deze code in; het scherm toont dan de leerlingen
 * als tegels en hun planning (alleen lezen). Alleen een versleutelde versie
 * wordt bewaard.
 */
export default function KlasschermInstelling() {
  const [actief, setActief] = useState(null)
  const [code, setCode] = useState('')
  const [melding, setMelding] = useState(null)
  const [bezig, setBezig] = useState(false)

  useEffect(() => {
    api('beheer', { body: { action: 'school_naam' } }).then(r => setActief(!!r.displayCodeActief))
  }, [])

  async function bewaar(nieuw) {
    setBezig(true); setMelding(null)
    const r = await api('beheer', { body: { action: 'display_code', code: nieuw } })
    setBezig(false)
    if (r.error) return setMelding({ goed: false, tekst: r.error.message })
    setActief(!!r.actief); setCode('')
    setMelding({ goed: true, tekst: r.actief ? 'De nieuwe code is ingesteld.' : 'Het klasscherm staat uit.' })
  }

  return (
    <div>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: '#77756F' }}>
        Met deze code opent een scherm in de klas de weekplanning van alle leerlingen (alleen bekijken).
        {actief === null ? '' : actief ? ' Er is een code ingesteld.' : ' Er is nog geen code: het klasscherm staat uit.'}
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <input type="password" value={code} onChange={e => setCode(e.target.value)} placeholder="nieuwe code (min. 6 tekens)"
          autoComplete="new-password"
          style={{ width: 240, padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit' }} />
        <button type="button" style={knop(bezig || code.length < 6)} disabled={bezig || code.length < 6} onClick={() => bewaar(code)}>
          {bezig ? 'Opslaan…' : 'Code instellen'}
        </button>
        {actief && (
          <button type="button" onClick={() => bewaar(null)} disabled={bezig}
            style={{ ...knop(bezig), background: '#fee2e2', color: '#b91c1c' }}>Klasscherm uitzetten</button>
        )}
      </div>
      {melding && <p style={{ margin: '10px 0 0', fontSize: 13, fontWeight: 600, color: melding.goed ? '#065F46' : '#C0392B' }}>{melding.tekst}</p>}
    </div>
  )
}
