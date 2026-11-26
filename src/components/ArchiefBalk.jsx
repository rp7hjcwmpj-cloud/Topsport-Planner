import { useSchoolYear } from '../contexts/SchoolYearContext'

/**
 * Smalle balk bovenaan elk scherm zolang je een ander schooljaar bekijkt dan
 * het huidige (alleen voor wie mag wisselen: het recht Instellingen).
 */
export default function ArchiefBalk() {
  const { activeYear, huidigJaar, isHuidig, magWisselen, terugNaarHuidig } = useSchoolYear()
  if (!magWisselen || !activeYear || isHuidig) return null
  const archief = !!activeYear.afgesloten
  return (
    <div role="status" style={{ ...S.balk, ...(archief ? S.archief : S.anders) }}>
      <span>
        {archief
          ? <>Archief <b>{activeYear.label}</b>: alleen bekijken</>
          : <>Je bekijkt schooljaar <b>{activeYear.label}</b> (niet het huidige jaar)</>}
      </span>
      <button type="button" onClick={terugNaarHuidig} style={S.knop}>Terug naar {huidigJaar?.label ?? 'huidig jaar'}</button>
    </div>
  )
}

const S = {
  balk: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, flexWrap: 'wrap',
    padding: '6px 16px', fontSize: 13, fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    position: 'sticky', top: 0, zIndex: 150,
  },
  archief: { background: '#44423D', color: '#fff' },
  anders: { background: '#D9620B', color: '#fff' },
  knop: {
    border: '1.5px solid rgba(255,255,255,0.7)', background: 'transparent', color: '#fff', borderRadius: 6,
    padding: '2px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
