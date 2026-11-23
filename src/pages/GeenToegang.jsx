import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

export default function GeenToegang() {
  const navigate = useNavigate()
  const { user, roles, signOut } = useAuth()
  const zonderRol = !!user && roles.length === 0
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: 16, padding: 24, textAlign: 'center', fontFamily: "'Nunito', system-ui, sans-serif", background: '#F5F2EE' }}>
      <h2 style={{ margin: 0 }}>{zonderRol ? 'Nog geen toegang' : 'Geen toegang'}</h2>
      <p style={{ color: '#666', margin: 0, maxWidth: 420 }}>
        {zonderRol
          ? <>Je bent ingelogd als <b>{user.email}</b>, maar dit account heeft nog geen rol in de weekplanning. Vraag de beheerder of coördinator om je toe te voegen.</>
          : 'Je hebt geen toegang tot deze pagina.'}
      </p>
      <div style={{ display: 'flex', gap: 10 }}>
        {!zonderRol && (
          <button onClick={() => navigate('/')} style={{ padding: '8px 18px', border: '1.5px solid #ddd', borderRadius: 8, cursor: 'pointer', background: '#fff' }}>
            Terug naar dashboard
          </button>
        )}
        {user && (
          <button onClick={signOut} style={{ padding: '8px 18px', border: '1.5px solid #ddd', borderRadius: 8, cursor: 'pointer', background: '#fff' }}>
            Uitloggen
          </button>
        )}
      </div>
    </div>
  )
}
