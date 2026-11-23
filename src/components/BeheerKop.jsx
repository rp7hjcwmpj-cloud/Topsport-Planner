import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import logo2scool from '../assets/startpagina/2scool.webp'

// Kop en titel voor de beheerpagina's, in de stijl van de startpagina
// ("2scool apps v2"): logo, terugknop, rol en Uitloggen, daaronder de titel.
export const KLEUR = {
  ink: '#1F1E1C', muted: '#68625B', card: '#F6F5F3', soft: '#EFEDEA', line: '#E8E5E0', blue: '#0056D2',
}
export const LETTER = '"Poppins", "Avenir Next", "Segoe UI", system-ui, sans-serif'

export default function BeheerKop({ eyebrow, titel, lede, rol }) {
  const navigate = useNavigate()
  const { isSuperAdmin, signOut } = useAuth()
  const rolLabel = isSuperAdmin ? 'Superadmin' : rol

  async function uitloggen() {
    await signOut()
    navigate('/login')
  }

  return (
    <>
      <header style={S.header}>
        <button style={S.logoBtn} onClick={() => navigate('/')} aria-label="Naar de startpagina">
          <img src={logo2scool} alt="2scool" style={S.logo} />
        </button>
        <div style={S.rechts}>
          <button style={S.terug} onClick={() => navigate('/')}>← Terug naar apps</button>
          {rolLabel && <span style={S.rol}><span style={S.rolDot} />{rolLabel}</span>}
          <button style={S.uit} onClick={uitloggen}>Uitloggen</button>
        </div>
      </header>
      <section style={S.intro}>
        {eyebrow && <div style={S.eyebrow}>{eyebrow}</div>}
        <h1 style={S.h1}>{titel}<span style={{ color: KLEUR.blue }}>.</span></h1>
        {lede && <p style={S.lede}>{lede}</p>}
      </section>
    </>
  )
}

const S = {
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16,
    height: 76,
  },
  logoBtn: { border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'block' },
  logo: { height: 44, width: 'auto', display: 'block' },
  rechts: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' },
  terug: {
    padding: '8px 16px', border: `1px solid ${KLEUR.line}`, borderRadius: 999, backgroundColor: KLEUR.card,
    color: KLEUR.ink, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
  },
  rol: {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 6px',
    fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#C2410C',
  },
  rolDot: { width: 6, height: 6, borderRadius: '50%', backgroundColor: '#C2410C' },
  uit: {
    padding: '8px 18px', border: 'none', borderRadius: 999, backgroundColor: KLEUR.ink,
    color: '#fff', fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
  },
  intro: { padding: '32px 0 28px' },
  eyebrow: {
    fontSize: 11.5, fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase',
    color: KLEUR.muted, marginBottom: 12,
  },
  h1: { margin: 0, fontWeight: 800, fontSize: 'clamp(30px, 4.4vw, 48px)', lineHeight: 1.02, letterSpacing: '-0.035em', color: KLEUR.ink },
  lede: { margin: '14px 0 0', fontSize: 15.5, lineHeight: 1.6, color: KLEUR.muted, maxWidth: 620 },
}
