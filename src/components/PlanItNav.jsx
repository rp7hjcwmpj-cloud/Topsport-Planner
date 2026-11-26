import { useLocation, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useFeatures } from '../contexts/FeaturesContext'
import Icoon from './Icoon'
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
    { k: 'dash', pad: '/', icoon: 'huis', titel: 'Dashboard', desc: 'Terug naar het dashboard' },
    isEnabled('planner_leerlingen') && (role === 'leerling' || role === 'display' || heeftRecht('planner_bekijken')) &&
      { k: 'planner', pad: '/week', icoon: 'kalender', titel: 'Planner', desc: persoonlijk ? 'Je week, met je huiswerk' : 'Weekplanning en huiswerk per leerling' },
    heeftRecht('beschikbaarheid') && role !== 'admin' &&
      { k: 'besch', pad: '/beschikbaarheid', icoon: 'klok', titel: 'Beschikbaarheid', desc: 'Je eigen rooster uit Zermelo' },
    heeftRecht('coachgesprek') && isEnabled('coachgesprek') &&
      { k: 'coach', pad: '/coachgesprek', icoon: 'gesprek', titel: 'Coachgesprek', desc: 'Gesprek starten of terugzien' },
    heeftRecht('vergadering') &&
      { k: 'verg', pad: '/vergadering', icoon: 'vergadering', titel: 'Vergadering', desc: 'Agenda, check-in en acties' },
    heeftRecht('planner_bewerken') && !persoonlijk &&
      { k: 'tts', pad: '/toetsen', icoon: 'rooster', titel: 'Toetsen', desc: 'Toetsen plannen, koppelen en uit Excel importeren' },
    heeftRecht('leerlingen_beheren') && isEnabled('planner_leerlingen') &&
      { k: 'lln', pad: '/leerlingen', icoon: 'leerlingen', titel: 'Leerlingen', desc: 'Leerlingen en klassen' },
  ].filter(Boolean)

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
