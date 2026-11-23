import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useFeatures } from '../contexts/FeaturesContext'
import PlanDashboard from './PlanDashboard'
import Klasscherm from './Klasscherm'

// Startscherm: het dashboard, of het klasscherm voor wie met die code inlogde
export default function Dashboard() {
  const { user, userRole, signOut, effectiveSchoolId } = useAuth()
  const { isEnabled } = useFeatures()
  const navigate = useNavigate()
  const role = userRole?.role
  const [org, setOrg] = useState(null)

  useEffect(() => {
    if (!effectiveSchoolId) return
    supabase.from('organizations').select('name, logo_url').eq('id', effectiveSchoolId).maybeSingle()
      .then(({ data }) => setOrg(data ?? null))
  }, [effectiveSchoolId])

  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  if (role === 'display') return <Klasscherm orgNaam={org?.name} onSignOut={handleSignOut} />

  return (
    <PlanDashboard
      role={role}
      isAdmin={['admin', 'coordinator'].includes(role)}
      isEnabled={isEnabled}
      navigate={navigate}
      orgNaam={org?.name}
      orgLogo={org?.logo_url}
      email={user?.email}
      onSignOut={handleSignOut}
    />
  )
}
