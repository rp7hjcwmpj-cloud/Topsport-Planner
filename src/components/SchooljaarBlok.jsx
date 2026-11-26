import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useSchoolYear } from '../contexts/SchoolYearContext'
import Icoon from './Icoon'

/**
 * Schooljaar (bovenaan Instellingen): één regel met de keuze van het jaar, een
 * potloodje om dat jaar te bewerken en een plusje voor een nieuw jaar.
 *
 * Het potloodje opent een venster met tabbladen:
 *   Algemeen     naam en datums, huidig jaar, klassen en vakken bewaren, afsluiten
 *   Periodes, Vakanties, Studiedagen, Toetsweken
 * De laatste vier komen van Instellingen (JaarOnderdelen), via de prop onderdelen.
 */
const datumKort = (iso) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '–'
const tijdNl = (ts) => ts ? new Date(ts).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null

// Voorstel voor het volgende jaar: 2026/2027 → 2027/2028, datums een jaar later
function volgendJaar(j) {
  const m = String(j?.label ?? '').match(/(\d{4})\D+(\d{2,4})/)
  const label = m ? `${Number(m[1]) + 1}/${Number(m[2].length === 2 ? `20${m[2]}` : m[2]) + 1}` : ''
  const plus = (iso) => iso ? `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}` : ''
  return { label, van: plus(j?.year_from), tot: plus(j?.year_to) }
}

const TABS = [
  { key: 'algemeen', label: 'Algemeen' },
  { key: 'periodes', label: 'Periodes' },
  { key: 'vakanties', label: 'Vakanties' },
  { key: 'studiedagen', label: 'Studiedagen' },
  { key: 'toetsweken', label: 'Toetsweken' },
]

export default function SchooljaarBlok({ onderdelen }) {
  const { schoolYears, activeYear, huidigJaar, switchYear } = useSchoolYear()
  const [bewerken, setBewerken] = useState(false)
  const [nieuw, setNieuw] = useState(false)
  const j = activeYear

  return (
    <section style={S.blok} aria-label="Schooljaar">
      <span style={S.eyebrow}>Schooljaar</span>
      {schoolYears.length === 0 ? (
        <span style={S.leeg}>Nog geen schooljaar</span>
      ) : (
        <select value={j?.id ?? ''} onChange={e => switchYear(e.target.value)} style={S.keuze} aria-label="Schooljaar kiezen">
          {schoolYears.map(y => (
            <option key={y.id} value={y.id}>
              {y.label}{y.id === huidigJaar?.id ? ' · huidig' : ''}{y.afgesloten ? ' · afgesloten' : ''}
            </option>
          ))}
        </select>
      )}
      {j && <span style={S.datums}>{datumKort(j.year_from)} – {datumKort(j.year_to)}</span>}
      <span style={{ flex: 1 }} />
      {j && (
        <button type="button" style={S.icoon} onClick={() => setBewerken(true)} title={`${j.label} bewerken`} aria-label={`${j.label} bewerken`}>
          <Icoon naam="potlood" kleur="#2D82B5" size={18} />
        </button>
      )}
      <button type="button" style={S.icoon} onClick={() => setNieuw(true)} title="Nieuw schooljaar" aria-label="Nieuw schooljaar">
        <span style={{ fontSize: 20, lineHeight: 1, color: '#2D82B5', fontWeight: 600 }}>+</span>
      </button>

      {bewerken && j && <BewerkVenster jaar={j} onderdelen={onderdelen} onClose={() => setBewerken(false)} />}
      {nieuw && <NieuwVenster onClose={() => setNieuw(false)} />}
    </section>
  )
}

// ── Venster: een schooljaar bewerken ─────────────────────────────────────────
function BewerkVenster({ jaar, onderdelen, onClose }) {
  const { isOrgAdmin } = useAuth()
  const { huidigJaar, updateYear, vastleggen, maakHuidig, afsluiten } = useSchoolYear()
  const [tab, setTab] = useState('algemeen')
  const [label, setLabel] = useState(jaar.label)
  const [van, setVan] = useState(jaar.year_from ?? '')
  const [tot, setTot] = useState(jaar.year_to ?? '')
  const [bezig, setBezig] = useState(null)
  const [melding, setMelding] = useState(null)
  const isHuidig = jaar.id === huidigJaar?.id
  const archief = !!jaar.afgesloten
  const gewijzigd = label !== jaar.label || van !== (jaar.year_from ?? '') || tot !== (jaar.year_to ?? '')

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape' && !bezig) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [bezig, onClose])

  async function doe(naam, fn, gelukt) {
    setBezig(naam); setMelding(null)
    try {
      const r = await fn()
      setMelding({ goed: true, tekst: typeof gelukt === 'function' ? gelukt(r) : gelukt })
    } catch (e) {
      setMelding({ goed: false, tekst: e?.message || 'Dat is niet gelukt.' })
    } finally { setBezig(null) }
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={S.venster} onClick={e => e.stopPropagation()} role="dialog" aria-label={`Schooljaar ${jaar.label} bewerken`}>
        <div style={S.vKop}>
          <div>
            <h2 style={S.vTitel}>Schooljaar {jaar.label}</h2>
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              {isHuidig && <span style={{ ...S.chip, ...S.chipHuidig }}>huidig jaar</span>}
              {archief && <span style={{ ...S.chip, ...S.chipArchief }}>afgesloten · alleen bekijken</span>}
            </div>
          </div>
          <button type="button" style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        <div style={S.tabs} role="tablist">
          {TABS.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              style={{ ...S.tab, ...(tab === t.key ? S.tabAan : {}) }}>{t.label}</button>
          ))}
        </div>

        <div style={S.vInhoud}>
          {tab === 'algemeen' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <fieldset disabled={archief} style={S.fieldset}>
                <div style={S.rij}>
                  <label style={S.veld}><span style={S.label}>Naam</span>
                    <input style={S.input} value={label} onChange={e => setLabel(e.target.value)} placeholder="2026/2027" /></label>
                  <label style={S.veld}><span style={S.label}>Eerste dag</span>
                    <input type="date" style={S.input} value={van} onChange={e => setVan(e.target.value)} /></label>
                  <label style={S.veld}><span style={S.label}>Laatste dag</span>
                    <input type="date" style={S.input} value={tot} onChange={e => setTot(e.target.value)} /></label>
                </div>
                {!archief && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="button" style={S.knop} disabled={!gewijzigd || !label.trim() || !!bezig}
                      onClick={() => doe('opslaan', () => updateYear(jaar.id, { label: label.trim(), year_from: van || null, year_to: tot || null }), 'Opgeslagen.')}>
                      {bezig === 'opslaan' ? 'Opslaan…' : 'Opslaan'}
                    </button>
                  </div>
                )}
              </fieldset>

              <div style={S.actieLijst}>
                <Actie titel="Klassen en vakken bewaren"
                  uitleg={jaar.vastgelegd_op ? `Laatst bewaard op ${tijdNl(jaar.vastgelegd_op)}.` : 'Nog niet bewaard. Gebeurt ook vanzelf bij een nieuw schooljaar en bij afsluiten.'}
                  knop={archief ? null : (bezig === 'vast' ? 'Bezig…' : 'Bewaren')} disabled={!!bezig}
                  onClick={() => doe('vast', () => vastleggen(jaar.id), (r) => `Klassen en vakken van ${r?.aantal ?? 0} leerlingen bewaard.`)} />
                <Actie titel="Huidig schooljaar"
                  uitleg={isHuidig ? 'Dit is het jaar waarin de hele school nu werkt.' : 'Iedereen werkt in het huidige jaar. Alleen wie bij Instellingen mag, kan andere jaren openen.'}
                  knop={isHuidig || archief ? null : 'Maak huidig'} disabled={!!bezig}
                  onClick={() => window.confirm(`${jaar.label} het huidige schooljaar maken?`) && doe('huidig', () => maakHuidig(jaar.id), `${jaar.label} is nu het huidige schooljaar.`)} />
                {archief ? (
                  <Actie titel="Afgesloten"
                    uitleg={isOrgAdmin ? 'Alles blijft bewaard en te bekijken. Heropen het jaar om weer te kunnen wijzigen.' : 'Alles blijft bewaard en te bekijken. Alleen een beheerder kan het jaar heropenen.'}
                    knop={isOrgAdmin ? 'Heropenen' : null} disabled={!!bezig}
                    onClick={() => window.confirm(`${jaar.label} heropenen?`) && doe('open', () => afsluiten(jaar.id, false), `${jaar.label} is heropend.`)} />
                ) : (
                  <Actie titel="Afsluiten (archief)" rood
                    uitleg={isHuidig ? 'Kan pas als dit niet meer het huidige jaar is.' : 'Het jaar wordt een archief: alles blijft te bekijken, maar wijzigen kan niet meer.'}
                    knop={isHuidig ? null : 'Afsluiten'} disabled={!!bezig}
                    onClick={() => window.confirm(`${jaar.label} afsluiten? Alleen een beheerder kan het daarna heropenen.`) && doe('sluit', () => afsluiten(jaar.id, true), `${jaar.label} is afgesloten.`)} />
                )}
              </div>
              {melding && <p style={{ ...S.melding, ...(melding.goed ? S.goed : S.fout) }}>{melding.tekst}</p>}
            </div>
          ) : (
            <>
              {archief && <p style={{ ...S.melding, ...S.grijs, marginTop: 0 }}>Dit jaar is afgesloten: je kunt alles bekijken, maar niet wijzigen.</p>}
              {onderdelen?.(jaar, tab)}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Actie({ titel, uitleg, knop, onClick, disabled, rood }) {
  return (
    <div style={S.actie}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>{titel}</div>
        <div style={{ fontSize: 12.5, color: '#77756F', marginTop: 2 }}>{uitleg}</div>
      </div>
      {knop && <button type="button" style={rood ? S.knopRood : S.knopLicht} onClick={onClick} disabled={disabled}>{knop}</button>}
    </div>
  )
}

// ── Venster: nieuw schooljaar ────────────────────────────────────────────────
function NieuwVenster({ onClose }) {
  const { huidigJaar, activeYear, createYear, vastleggen, maakHuidig, switchYear, terugNaarHuidig } = useSchoolYear()
  const voorstel = volgendJaar(huidigJaar ?? activeYear)
  const [label, setLabel] = useState(voorstel.label)
  const [van, setVan] = useState(voorstel.van)
  const [tot, setTot] = useState(voorstel.tot)
  const [overstappen, setOverstappen] = useState(!!huidigJaar)
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState(null)

  async function maak() {
    if (!label.trim()) { setFout('Vul een naam in, bijvoorbeeld 2027/2028.'); return }
    setBezig(true); setFout(null)
    try {
      if (overstappen && huidigJaar && !huidigJaar.afgesloten) await vastleggen(huidigJaar.id)
      const j = await createYear(label.trim(), van || null, tot || null)
      if (overstappen) { await maakHuidig(j.id); terugNaarHuidig() } else switchYear(j.id)
      onClose()
    } catch (e) {
      setFout(e?.message || 'Aanmaken is niet gelukt.')
      setBezig(false)
    }
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={{ ...S.venster, width: 'min(560px, 100%)' }} onClick={e => e.stopPropagation()} role="dialog" aria-label="Nieuw schooljaar">
        <div style={S.vKop}>
          <h2 style={S.vTitel}>Nieuw schooljaar</h2>
          <button type="button" style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>
        <div style={{ ...S.vInhoud, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={S.rij}>
            <label style={S.veld}><span style={S.label}>Naam</span>
              <input style={S.input} value={label} onChange={e => setLabel(e.target.value)} placeholder="2027/2028" autoFocus /></label>
            <label style={S.veld}><span style={S.label}>Eerste dag</span>
              <input type="date" style={S.input} value={van} onChange={e => setVan(e.target.value)} /></label>
            <label style={S.veld}><span style={S.label}>Laatste dag</span>
              <input type="date" style={S.input} value={tot} onChange={e => setTot(e.target.value)} /></label>
          </div>
          {huidigJaar && (
            <label style={S.vink}>
              <input type="checkbox" checked={overstappen} onChange={e => setOverstappen(e.target.checked)} style={{ accentColor: '#2D82B5', marginTop: 2 }} />
              <span>Overstappen: eerst de klassen en vakken van {huidigJaar.label} bewaren, en dan dit het huidige schooljaar maken.</span>
            </label>
          )}
          <p style={{ fontSize: 12.5, color: '#77756F', margin: 0 }}>Periodes, vakanties, studiedagen en toetsweken vul je daarna in met het potloodje.</p>
          {fout && <p style={{ ...S.melding, ...S.fout }}>{fout}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" style={S.knopGrijs} onClick={onClose} disabled={bezig}>Annuleren</button>
            <button type="button" style={S.knop} onClick={maak} disabled={bezig}>{bezig ? 'Bezig…' : 'Aanmaken'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

const S = {
  blok: { background: '#fff', borderRadius: 14, border: '1.5px solid #F3D2A6', padding: '12px 16px', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  eyebrow: { fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#D9620B' },
  leeg: { fontSize: 18, fontWeight: 700, color: '#77756F' },
  keuze: { fontSize: 18, fontWeight: 700, color: '#1E1F22', fontFamily: 'inherit', border: '1.5px solid #E7E4DE', borderRadius: 8, padding: '4px 8px', background: '#F7F6F3', cursor: 'pointer', maxWidth: '100%' },
  datums: { fontSize: 13, color: '#77756F' },
  icoon: { width: 36, height: 36, borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },

  overlay: { position: 'fixed', inset: 0, background: 'rgba(30,31,34,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '32px 16px', overflowY: 'auto', zIndex: 200 },
  venster: { background: '#F7F6F3', borderRadius: 16, boxShadow: '0 10px 40px rgba(0,0,0,0.2)', width: 'min(820px, 100%)', margin: 'auto 0', overflow: 'hidden', boxSizing: 'border-box' },
  vKop: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '18px 22px 12px', background: '#fff' },
  vTitel: { fontSize: 19, fontWeight: 700, margin: 0, color: '#1E1F22' },
  sluit: { border: 0, background: 'none', cursor: 'pointer', color: '#77756F', padding: 4 },
  tabs: { display: 'flex', gap: 0, padding: '0 14px', background: '#fff', borderBottom: '1.5px solid #E7E4DE', overflowX: 'auto' },
  tab: { padding: '10px 14px', border: 'none', background: 'none', fontFamily: 'inherit', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', color: '#777', borderBottom: '2.5px solid transparent', marginBottom: -1.5, whiteSpace: 'nowrap' },
  tabAan: { color: '#2D82B5', borderBottomColor: '#2D82B5' },
  vInhoud: { padding: '20px 22px 22px' },
  chip: { fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '3px 10px' },
  chipHuidig: { background: '#D1FAE5', color: '#065F46' },
  chipArchief: { background: '#EDEBE7', color: '#55534E' },

  fieldset: { border: 0, padding: 0, margin: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 },
  rij: { display: 'flex', gap: 10, flexWrap: 'wrap' },
  veld: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 150px' },
  label: { fontSize: 12.5, fontWeight: 600, color: '#555' },
  input: { padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', background: '#fff', boxSizing: 'border-box', width: '100%' },
  vink: { display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13.5, color: '#333' },
  actieLijst: { background: '#fff', border: '1px solid #E7E4DE', borderRadius: 12, overflow: 'hidden' },
  actie: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', borderBottom: '1px solid #F0EEE9' },
  knop: { padding: '8px 16px', borderRadius: 8, border: 'none', background: '#2D82B5', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  knopGrijs: { padding: '8px 16px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#EDEBE7', color: '#333', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  knopLicht: { padding: '7px 14px', borderRadius: 8, border: '1.5px solid #2D82B5', background: '#fff', color: '#2D82B5', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 },
  knopRood: { padding: '7px 14px', borderRadius: 8, border: '1.5px solid #fca5a5', background: '#fee2e2', color: '#b91c1c', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 },
  melding: { margin: 0, borderRadius: 10, padding: '10px 14px', fontSize: 13.5 },
  goed: { background: '#ECFDF5', color: '#065F46' },
  fout: { background: '#FEF2F2', color: '#B91C1C' },
  grijs: { background: '#EDEBE7', color: '#44423D', marginBottom: 14 },
}
