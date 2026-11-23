import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { supabase } from '../lib/supabase'
import logoPlanit from '../assets/logo-planit.png'
import './PlanDashboard.css'

// Klasscherm (uit de weekplanning-app): tegels met de voornamen van de
// leerlingen. Een tik opent de weekplanning van die leerling, alleen lezen.
export default function Klasscherm({ orgNaam, onSignOut }) {
  const navigate = useNavigate()
  const [leerlingen, setLeerlingen] = useState(null)
  const [zoek, setZoek] = useState('')

  useEffect(() => {
    supabase.from('students').select('id, name, klass').order('name')
      .then(({ data }) => setLeerlingen(data ?? []))
  }, [])

  const lijst = (leerlingen ?? []).filter(s => !zoek.trim() || s.name.toLowerCase().includes(zoek.toLowerCase()) || (s.klass ?? '').toLowerCase().includes(zoek.toLowerCase()))

  return (
    <div className="pn">
      <div className="pn-app">
        <header className="pn-top">
          <span className="pn-brand"><img src={logoPlanit} alt="Weekplanning" /></span>
          {orgNaam && <span className="pn-school"><span>{orgNaam}</span></span>}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            <input value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek je naam…" aria-label="Zoek je naam"
              style={{ padding: '9px 14px', border: '1px solid #E7E4DE', borderRadius: 999, fontSize: 14, fontFamily: 'inherit', minWidth: 0 }} />
            <button type="button" className="pn-ib" onClick={onSignOut} aria-label="Klasscherm sluiten" title="Klasscherm sluiten">
              <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </header>
        <section className="pn-hero"><div><div className="pn-eyebrow">Klasscherm</div><h1>Tik op je naam</h1></div></section>
        <div style={S.raster}>
          {lijst.map(s => {
            const voornaam = s.name.trim().split(/\s+/)[0]
            return (
              <button key={s.id} type="button" style={S.tegel} onClick={() => navigate(`/week?leerling=${s.id}`)}>
                <span style={S.letter}>{voornaam[0] ?? '?'}</span>
                <span style={S.naam}>{voornaam}</span>
                <span style={S.klas}>{s.klass ?? ''}</span>
              </button>
            )
          })}
          {leerlingen && lijst.length === 0 && <p className="pn-empty">Geen leerlingen gevonden.</p>}
          {!leerlingen && <p className="pn-empty">Laden…</p>}
        </div>
      </div>
    </div>
  )
}

const S = {
  raster: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 14, padding: '8px 0 32px' },
  tegel: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '20px 10px',
    background: '#fff', border: '1px solid #EDEBE7', borderRadius: 16, cursor: 'pointer', fontFamily: 'inherit',
    boxShadow: '0 1px 2px rgba(30,31,34,.05)',
  },
  letter: { width: 52, height: 52, borderRadius: '50%', background: '#E5EFF6', color: '#2D82B5', display: 'grid', placeItems: 'center', fontSize: 22, fontWeight: 700 },
  naam: { fontSize: 16, fontWeight: 600, color: '#1E1F22' },
  klas: { fontSize: 12, color: '#A8A59F', minHeight: 14 },
}
