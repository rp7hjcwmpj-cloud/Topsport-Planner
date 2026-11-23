import { useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import logoPlanIt from '../assets/logo-planit.png'
import VerlofTeller from './VerlofTeller'
import PlanItNav from './PlanItNav'
const logo2Scool = '/2scool-logo.png'

/**
 * Oranje topbalk die op elke pagina staat.
 * - Terugknop (‹) navigeert naar `backTo` (standaard /)
 * - Links het productlogo: Plan-it bij product="plan_it", anders 2Scool
 * - In het midden logo en naam van de organisatie (effectiveSchoolId)
 * - Optioneel: geef `children` mee voor extra knoppen rechts in de balk
 * Plan-it: terugknop en logo staan los op de achtergrond, daarna een oranje
 * balk met afgeronde hoeken, en rechts daarvan de knoppen (children).
 */
export default function AppBar({ children, backTo = '/', product }) {
  const navigate = useNavigate()
  const { effectiveSchoolId } = useAuth()
  const [schoolName, setSchoolName] = useState(null)

  const [logoUrl, setLogoUrl] = useState(null)

  useEffect(() => {
    if (!effectiveSchoolId) return
    supabase.from('organizations').select('name, logo_url').eq('id', effectiveSchoolId).single()
      .then(({ data }) => {
        if (data) {
          setSchoolName(data.name)
          setLogoUrl(data.logo_url || null)
        }
      })
  }, [effectiveSchoolId])

  // Plan-it: de oranje balk en zijn inhoud zijn half zo groot
  const klein = product === 'plan_it'
  const organisatie = (
    <div style={{ ...S.schoolGroup, ...(klein ? S.schoolGroupKlein : {}) }}>
      {logoUrl ? (
        <img src={logoUrl} alt="logo" style={{ ...S.logo, ...(klein ? S.logoKlein : {}) }}
          onError={e => (e.target.style.display = 'none')} />
      ) : klein && schoolName && (
        // Geen logo: de beginletters van de school, zoals op het dashboard
        <b style={S.initialen}>{schoolName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</b>
      )}
      <span style={{ ...S.schoolName, ...(klein ? S.schoolNameKlein : {}) }}>{schoolName ?? '…'}</span>
    </div>
  )

  if (product === 'plan_it') {
    return (
      <div style={S.planRij}>
        <button
          style={S.backBtnLicht}
          onClick={() => navigate(backTo)}
          title="Terug naar hoofdscherm"
          onMouseEnter={e => (e.currentTarget.style.borderColor = '#D9D6D0')}
          onMouseLeave={e => (e.currentTarget.style.borderColor = '#E7E4DE')}
        >
          ‹
        </button>
        <img src={logoPlanIt} alt="2Scool Plan-it" style={S.planLogo} />
        <div style={S.planMidden}>
          <div style={S.planBalk}>
            {organisatie}
          </div>
        </div>
        {/* Rechts: knipperende teller met open verlofaanvragen, en de snelkoppelingen naar de onderdelen */}
        <div style={S.planKnoppen}>
          <VerlofTeller />
          {children}
        </div>
        <PlanItNav />
      </div>
    )
  }

  return (
    <div style={S.bar}>
      <button
        style={S.backBtn}
        onClick={() => navigate(backTo)}
        title="Terug naar hoofdscherm"
        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.25)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.15)')}
      >
        ‹
      </button>

      <img src={logo2Scool} alt="2Scool" style={S.appLogo} />

      {organisatie}

      {children && <div style={S.extra}>{children}</div>}
    </div>
  )
}

const S = {
  bar: {
    background: 'linear-gradient(135deg, #C85A00 0%, #E06800 100%)',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '0 20px',
    height: 52,
    boxShadow: '0 2px 8px rgba(200,90,0,0.25)',
    position: 'sticky',
    top: 0,
    zIndex: 100,
  },
  backBtn: {
    background: 'rgba(255,255,255,0.15)',
    border: 'none',
    borderRadius: 8,
    color: '#fff',
    fontSize: 26,
    lineHeight: 1,
    width: 36,
    height: 36,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    padding: '0 0 2px',
    marginRight: 4,
    flexShrink: 0,
    transition: 'background .15s',
  },
  appLogo:    { height: 32, width: 'auto', objectFit: 'contain', flexShrink: 0, filter: 'brightness(0) invert(1)' },

  // Plan-it: rij op de lichte achtergrond, met de oranje balk rechts van het logo
  planRij: {
    position: 'sticky', top: 0, zIndex: 100,
    display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    // Zelfde achtergrond als de pagina eronder (die verschilt per pagina)
    padding: '3px 16px', background: 'inherit',
  },
  // Nieuw uiterlijk (zoals het Plan-it-dashboard): ronde knop, witte pil met de school
  backBtnLicht: {
    background: '#fff', border: '1px solid #E7E4DE', borderRadius: '50%',
    color: '#1E1F22', fontSize: 24, lineHeight: 1, width: 40, height: 40,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    cursor: 'pointer', padding: '0 0 2px', flexShrink: 0, transition: 'border-color .2s',
  },
  planLogo: { height: 58, width: 'auto', objectFit: 'contain', display: 'block', flexShrink: 0 },
  // De oranje balk is klein (een kwart van de breedte, 38 px hoog) en staat gecentreerd
  planMidden: { flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center' },
  planBalk: {
    position: 'relative', display: 'flex', alignItems: 'center', height: 38, padding: '0 6px',
    background: '#FFFFFF', border: '1px solid #F3D2A6', borderRadius: 999,
  },
  schoolGroupKlein: {
    position: 'static', transform: 'none', maxWidth: 360, gap: 8, borderRadius: 999,
    padding: '3px 10px 3px 3px', background: 'transparent',
  },
  logoKlein: { height: 26, maxWidth: 58, borderRadius: 999 },
  schoolNameKlein: { fontSize: 13, fontWeight: 500, color: '#1E1F22', letterSpacing: 0,
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" },
  initialen: {
    width: 24, height: 24, borderRadius: '50%', background: '#FDF1DA', color: '#F0A00A',
    display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 600, flexShrink: 0,
  },
  planKnoppen: { display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 },
  // Organisatie in het midden van de balk, los van de knoppen links en rechts
  schoolGroup: {
    position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)',
    maxWidth: '40%',
    display: 'flex', alignItems: 'center', gap: 10,
    background: 'rgba(255,255,255,0.18)', borderRadius: 10,
    padding: '4px 14px 4px 8px', flexShrink: 0,
  },
  logo:       { height: 34, width: 'auto', maxWidth: 80, borderRadius: 4, objectFit: 'contain', flexShrink: 0 },
  schoolName: {
    color: '#fff', fontWeight: 800, fontSize: 17, letterSpacing: '-0.01em',
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  },
  extra:      { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 },
}
