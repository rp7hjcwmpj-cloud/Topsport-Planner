import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
const logo = '/2scool-logo.png'

/**
 * Inloggen met het Microsoft-schoolaccount (docenten, coaches, leerlingen),
 * of met een code: ouders kijken mee met de code van hun kind, het klasscherm
 * opent met de code die de beheerder heeft ingesteld.
 */
export default function Login() {
  const { user, loading, signInWithMicrosoft, signInWithCode } = useAuth()
  const [modus, setModus] = useState('microsoft')   // 'microsoft' | 'ouder' | 'display'
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [bezig, setBezig] = useState(false)

  useEffect(() => { setError(null); setCode('') }, [modus])

  if (!loading && user) return <Navigate to="/" replace />

  async function handleCode(e) {
    e.preventDefault()
    setBezig(true); setError(null)
    const { error: err } = await signInWithCode(modus, code)
    setBezig(false)
    if (err) setError(err.message || 'Onjuiste code.')
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.header}>
          <img src={logo} alt="" style={styles.logoImg} />
          <h1 style={styles.titel}>Weekplanning</h1>
          <p style={styles.subtitle}>
            {modus === 'microsoft' ? 'Log in met je schoolaccount'
              : modus === 'ouder' ? 'Meekijken als ouder' : 'Klasscherm openen'}
          </p>
        </div>

        {modus === 'microsoft' && (
          <div style={styles.oauthGroup}>
            <button type="button" style={{ ...styles.oauthBtn, ...styles.oauthBtnGroot }} onClick={() => signInWithMicrosoft()}>
              <MicrosoftIcon /> Inloggen met Microsoft
            </button>
          </div>
        )}

        {modus !== 'microsoft' && (
          <form onSubmit={handleCode} style={styles.form}>
            <label style={styles.label}>
              {modus === 'ouder' ? 'Code van je kind (van de school gekregen)' : 'Code van het klasscherm'}
              <input value={code} onChange={e => setCode(e.target.value)} required autoFocus
                type={modus === 'display' ? 'password' : 'text'}
                placeholder={modus === 'ouder' ? 'XXXX-XXXX-XXXX' : ''}
                style={styles.input} autoComplete="off" />
            </label>
            {error && <p style={styles.error}>{error}</p>}
            <button type="submit" disabled={bezig} style={styles.submitBtn}>{bezig ? 'Bezig…' : 'Openen'}</button>
          </form>
        )}

        <div style={styles.divider}>
          <span style={styles.dividerLine} /><span style={styles.dividerText}>of</span><span style={styles.dividerLine} />
        </div>
        <div style={styles.wissel}>
          {modus !== 'microsoft' && <button type="button" style={styles.wijzigBtn} onClick={() => setModus('microsoft')}>Inloggen met Microsoft</button>}
          {modus !== 'ouder' && <button type="button" style={styles.wijzigBtn} onClick={() => setModus('ouder')}>Ik ben ouder</button>}
          {modus !== 'display' && <button type="button" style={styles.wijzigBtn} onClick={() => setModus('display')}>Klasscherm</button>}
        </div>
      </div>
    </div>
  )
}

const styles = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5F2EE',
    padding: '24px 16px',
    fontFamily: "'Nunito', system-ui, sans-serif",
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: '40px 36px',
    width: '100%',
    maxWidth: 420,
    boxShadow: '0 4px 32px rgba(0,0,0,0.08)',
  },
  header: { textAlign: 'center', marginBottom: 32 },
  logoImg: { height: 64, width: 'auto', marginBottom: 12, objectFit: 'contain' },
  subtitle: { margin: 0, color: '#666', fontSize: 14 },
  titel: { margin: '0 0 6px', fontSize: 22, fontWeight: 800, color: '#1A1A1A' },
  wissel: { display: 'flex', justifyContent: 'center', gap: 18, flexWrap: 'wrap' },
  oauthGroup: { display: 'flex', flexDirection: 'column', gap: 10 },
  oauthBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: '11px 16px',
    border: '1.5px solid #E0DAD3',
    borderRadius: 10,
    backgroundColor: '#fff',
    fontSize: 14,
    fontWeight: 500,
    color: '#1A1A1A',
    cursor: 'pointer',
    transition: 'background 0.15s',
  },
  appleBtn: { backgroundColor: '#000', color: '#fff', border: 'none' },
  // Laatst gebruikte methode: groter en duidelijk de eerste keuze
  oauthBtnGroot: { padding: '14px 16px', fontSize: 15, fontWeight: 600, borderWidth: 2, borderColor: '#C85A00' },
  divider: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    margin: '24px 0',
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#E0DAD3' },
  dividerText: { color: '#999', fontSize: 13 },
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
  label: { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, fontWeight: 500, color: '#333' },
  input: {
    padding: '10px 12px',
    border: '1.5px solid #E0DAD3',
    borderRadius: 8,
    fontSize: 15,
    outline: 'none',
    fontFamily: 'inherit',
  },
  error: { color: '#C0392B', fontSize: 13, margin: 0 },
  naarSite: { display: 'inline-block', marginBottom: 12, fontSize: 13, color: '#888', textDecoration: 'none' },
  vergetenBtn: {
    background: 'none', border: 'none', padding: 0, color: '#C85A00', fontSize: 13,
    cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline', alignSelf: 'center',
  },
  mailMelding: { color: '#2E7D32', fontSize: 13, margin: 0, textAlign: 'center' },
  emailRij: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    padding: '10px 12px', marginBottom: 20, backgroundColor: '#F5F2EE', borderRadius: 8,
  },
  emailTekst: { fontSize: 14, color: '#333', overflow: 'hidden', textOverflow: 'ellipsis' },
  wijzigBtn: {
    border: 'none', background: 'none', color: '#C85A00', fontSize: 13, fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit', padding: 0,
  },
  submitBtn: {
    padding: '12px',
    backgroundColor: '#C85A00',
    color: '#fff',
    border: 'none',
    borderRadius: 10,
    fontSize: 15,
    fontWeight: 600,
    cursor: 'pointer',
    marginTop: 4,
  },
}

// ── SVG iconen ──

function MicrosoftIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 21 21" fill="none">
      <rect x="1" y="1" width="9" height="9" fill="#F25022"/>
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00"/>
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF"/>
      <rect x="11" y="11" width="9" height="9" fill="#FFB900"/>
    </svg>
  )
}

