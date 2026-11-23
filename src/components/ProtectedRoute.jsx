import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

/**
 * ProtectedRoute
 *
 * Usage:
 *   <ProtectedRoute />                          → elke ingelogde gebruiker met een rol
 *   <ProtectedRoute product="plan_it" />        → alleen met een Plan-it-rol
 *   <ProtectedRoute roles={['admin','coordinator']} />  → Plan-it-rollen (impliceert plan_it)
 *   <ProtectedRoute recht="coachgesprek" />     → Plan-it, met dit recht (zie lib/rechten)
 *   <ProtectedRoute recht={['lesplanners', 'lesplanners_inzien']} /> → een van deze rechten
 *   <ProtectedRoute orgAdmin />                 → alleen schoolbeheerder
 *   <ProtectedRoute growRoles={['grow_admin']} />
 * De superadmin mag overal in.
 */
export default function ProtectedRoute({ children, roles, recht, product, orgAdmin, growRoles }) {
  const { user, userRole, roles: mijnRollen, growRol, isOrgAdmin, isSuperAdmin, loading, heeftRecht, rechtenGeladen } = useAuth()

  if (loading || (recht && !rechtenGeladen)) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <p>Laden…</p>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  // Ingelogd maar (nog) geen rol: de beheerder moet je eerst toevoegen
  if (mijnRollen.length === 0) {
    return <Navigate to="/geen-toegang" replace />
  }

  if (isSuperAdmin) return children

  const geenToegang = <Navigate to="/geen-toegang" replace />
  if ((product === 'plan_it' || roles || recht) && !userRole) return geenToegang
  // Toegang via een vaste rol (bijvoorbeeld leerling) of via een recht van de functie
  if (roles || recht) {
    const viaRol = !!roles && roles.includes(userRole.role)
    const viaRecht = !!recht && [].concat(recht).some(r => heeftRecht(r))
    if (!viaRol && !viaRecht) return geenToegang
  }
  if (orgAdmin && !isOrgAdmin) return geenToegang
  if (growRoles && !growRoles.includes(growRol?.role)) return geenToegang

  return children
}
