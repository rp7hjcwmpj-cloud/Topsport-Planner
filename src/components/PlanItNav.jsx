import { useLocation, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useFeatures } from '../contexts/FeaturesContext'
import Icoon from './Icoon'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import './PlanItNav.css'

/**
 * Snelkoppelingen naar de onderdelen van Plan-it, met rechts Instellingen en
 * Uitloggen. Staat op het dashboard en in de bovenbalk van elke Plan-it-pagina.
 * Wie welke knop ziet, volgt de rechten van de functie (Instellingen → Rollen).
 */
export default function PlanItNav() {
  const { userRole, heeftRecht, signOut, user } = useAuth()
  const { isEnabled } = useFeatures()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const role = userRole?.role
  const persoonlijk = role === 'leerling' || role === 'ouder'

  const modules = [
    isEnabled('planner_leerlingen') && (role === 'leerling' || role === 'display' || heeftRecht('planner_bekijken')) &&
      { k: 'planner', pad: '/week', icoon: 'kalender', titel: 'Planner', desc: persoonlijk ? 'Je week, met je huiswerk' : 'Weekplanning en huiswerk per leerling' },
    heeftRecht('coachgesprek') && isEnabled('coachgesprek') &&
      { k: 'coach', pad: '/coachgesprek', icoon: 'gesprek', titel: 'Coachgesprek', desc: 'Gesprek starten of terugzien' },
    heeftRecht('vergadering') &&
      { k: 'verg', pad: '/vergadering', icoon: 'vergadering', titel: 'Vergadering', desc: 'Agenda, check-in en acties' },
    heeftRecht('aanwezigheid') &&
      { k: 'aanw', pad: '/aanwezigheid', icoon: 'vink', titel: 'Aanwezigheid', desc: 'Aanwezigheid per dag doorgeven en exporteren' },
    heeftRecht('cijfers') &&
      { k: 'cij', pad: '/cijfers', icoon: 'toets', titel: 'Cijfers', desc: 'Cijfers invoeren en bekijken' },
    heeftRecht('planner_bewerken') && !persoonlijk &&
      { k: 'tts', pad: '/toetsen', icoon: 'rooster', titel: 'Toetsen', desc: 'Toetsrooster uit Excel importeren en inplannen' },
    heeftRecht('leerlingen_beheren') && isEnabled('planner_leerlingen') &&
      { k: 'lln', pad: '/leerlingen', icoon: 'leerlingen', titel: 'Leerlingen', desc: 'Leerlingen en klassen' },
  ].filter(Boolean)

  // Wijzigingslog: aantal nieuwe wijzigingen sinds het laatste bezoek
  const [nieuw, setNieuw] = useState(0)
  const magLog = !persoonlijk && heeftRecht('planner_bekijken') && !!user?.id
  useEffect(() => {
    if (!magLog) return
    const vanaf = user.wijzigingen_gezien ?? new Date(Date.now() - 7 * 864e5).toISOString()
    supabase.from('wijzigingen').select('id', { count: 'exact', head: true }).gt('created_at', vanaf)
      .then(({ count }) => setNieuw(count ?? 0))
  }, [magLog, user?.wijzigingen_gezien, pathname])

  const actief = (pad) => pathname === pad || pathname.startsWith(`${pad}/`) ? 'page' : undefined

  async function uitloggen() {
    await signOut()
    navigate('/login')
  }

  return (
    <div className="pin">
      <nav className="pin-nav" aria-label="Onderdelen van Plan-it">
        {modules.map(m => (
          <button key={m.k} type="button" onClick={() => navigate(m.pad)} title={m.desc} aria-current={actief(m.pad)}>
            <Icoon naam={m.icoon} kleur="currentColor" size={15} />{m.titel}
          </button>
        ))}
        {magLog && (
          <button type="button" className="pin-icoon" onClick={() => navigate('/wijzigingen')}
            aria-label={`Wijzigingen in de planning${nieuw ? ` (${nieuw} nieuw)` : ''}`} title="Wijzigingen in de planning"
            aria-current={actief('/wijzigingen')} style={{ position: 'relative' }}>
            <Icoon naam="klok" kleur="currentColor" size={16} />
            {nieuw > 0 && <span style={{ position: 'absolute', top: 2, right: 2, minWidth: 16, height: 16, padding: '0 4px', borderRadius: 999, background: '#C2410C', color: '#fff', fontSize: 10, fontWeight: 700, lineHeight: '16px', boxSizing: 'border-box' }}>{nieuw > 99 ? '99+' : nieuw}</span>}
          </button>
        )}
        {/* Instellingen en Uitloggen als icoon, in dezelfde balk */}
        {heeftRecht('instellingen') && (
          <button type="button" className="pin-icoon" onClick={() => navigate('/instellingen')}
            aria-label="Instellingen" title="Instellingen" aria-current={actief('/instellingen')}>
            <Icoon naam="instellingen" kleur="currentColor" size={16} />
          </button>
        )}
        <button type="button" className="pin-icoon" onClick={uitloggen} aria-label="Uitloggen"
          title={user?.email ? `Uitloggen (${user.email})` : 'Uitloggen'}>
          <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </nav>
    </div>
  )
}
