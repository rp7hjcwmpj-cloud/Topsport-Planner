import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { apiFetch, setCodeToken, getCodeToken, setHuidigeGebruiker } from '../lib/supabase'

const AuthContext = createContext(null)

/**
 * Inloggen:
 *  - Microsoft (schoolaccount) via de ingebouwde inlog van Azure Static Web Apps
 *    (/.auth/login/aad). De API weet daarna wie je bent.
 *  - Een code voor het klasscherm of voor ouders (POST /api/code-login).
 *
 * Rollen (tabel user_roles): admin | coordinator | coach | docent | leerling | ouder
 * en, met een code, display (klasscherm).
 *
 * De velden hieronder zijn dezelfde als in Plan-it, zodat de pagina's
 * ongewijzigd konden blijven.
 */
export function AuthProvider({ children }) {
  const [me, setMe] = useState(null)          // antwoord van /api/me
  const [loading, setLoading] = useState(true)

  const laad = useCallback(async () => {
    const r = await apiFetch('me', { method: 'GET' })
    setMe(r.error ? null : r)
    setLoading(false)
    return r
  }, [])

  useEffect(() => { laad() }, [laad])

  const codeLogin = !!(me && !me.user && me.kind && me.kind !== 'user')
  const user = me?.user
    ? { id: me.user.id, email: me.user.email, user_metadata: { full_name: me.user.naam }, wijzigingen_gezien: me.user.wijzigingen_gezien }
    : codeLogin ? { id: null, email: null, user_metadata: { full_name: me.kind === 'display' ? 'Klasscherm' : 'Ouder' }, viaCode: me.kind } : null
  setHuidigeGebruiker(user)
  const roles = me?.roles ?? (codeLogin ? [{ role: me.role, school_id: me.school_id, student_id: me.student_id, product: 'plan_it' }] : [])
  const effectiveSchoolId = me?.school_id ?? null
  const planRol = roles.find(r => r.school_id === effectiveSchoolId) ?? null
  const userRole = planRol
  const functie = me?.functie ?? null
  const rechten = me?.rechten ?? []

  const heeftRecht = useCallback((recht) => {
    if (planRol?.role === 'admin') return true
    return rechten.includes(recht)
  }, [planRol?.role, rechten])

  const signInWithMicrosoft = (email) => {
    setCodeToken(null)
    const hint = email ? `&login_hint=${encodeURIComponent(email)}` : ''
    window.location.href = `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent('/')}${hint}`
  }

  const signInWithCode = async (soort, code) => {
    const r = await apiFetch('code-login', { body: { soort, code } })
    if (r.error) return { error: r.error }
    setCodeToken(r.token)
    await laad()
    return { error: null }
  }

  const signOut = async () => {
    const viaCode = !!getCodeToken()
    setCodeToken(null)
    setMe(null)
    if (!viaCode) window.location.href = '/.auth/logout?post_logout_redirect_uri=/login'
  }

  const role = userRole?.role
  const isAdmin = () => role === 'admin'
  const isCoordinator = () => role === 'coordinator'
  const isCoach = () => role === 'coach'
  const isDocent = () => role === 'docent'
  const isLeerling = () => role === 'leerling'
  const isOuder = () => role === 'ouder'
  const isDisplay = () => role === 'display'
  const canEdit = () => ['admin', 'coordinator'].includes(role)

  return (
    <AuthContext.Provider value={{
      user,
      userRole,
      roles,
      planRol,
      growRol: null,
      isOrgAdmin: role === 'admin',
      loading,
      herlaadRollen: laad,
      functie,
      heeftRecht,
      rechtenGeladen: !loading,
      // Eén school: geen superadmin
      isSuperAdmin: false,
      activeSchoolId: effectiveSchoolId,
      effectiveSchoolId,
      switchSchool: () => {},
      clearActiveSchool: () => {},
      // Inloggen
      signInWithMicrosoft,
      signInWithCode,
      signOut,
      // Rollen
      isAdmin, isCoordinator, isCoach, isDocent, isLeerling, isOuder, isDisplay,
      canEdit,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
