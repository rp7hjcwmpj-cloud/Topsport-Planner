import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import Icoon from './Icoon'

/**
 * Toetsen uit een PTA (Instellingen → PTA's → Toetsen genereren).
 * Haalt de toetsen uit de PDF (serverfunctie pta_genereren), laat ze
 * controleren en bewaart ze (pta_opslaan). Daarna staan ze bij Toetsen →
 * PTA-toetsen, en stelt "Toets plannen" ze voor.
 */
export default function PtaToetsenVenster({ doc, onKlaar, onClose }) {
  const [rijen, setRijen]     = useState(null)
  const [bron, setBron]       = useState(null)        // 'opgeslagen' | 'nieuw'
  const [info, setInfo]       = useState(null)        // { schooljaar, studie }
  const [alleenDitJaar, setAlleenDitJaar] = useState(true)
  const [bezig, setBezig]     = useState(null)
  const [fout, setFout]       = useState(null)
  const [gewijzigd, setGewijzigd] = useState(false)

  useEffect(() => {
    supabase.from('pta_toetsen').select('*').eq('document_id', doc.id).order('volgorde')
      .then(({ data }) => {
        if (data?.length) { setRijen(data.map(r => ({ ...r, _mee: true }))); setBron('opgeslagen') }
        else genereer()
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id])

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape' && !bezig) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [bezig, onClose])

  async function genereer() {
    setBezig('genereren'); setFout(null)
    const { data, error } = await supabase.rpc('pta_genereren', { p_document: doc.id })
    setBezig(null)
    if (error) { setFout(error.message); setRijen(r => r ?? []); return }
    // Wat al gekoppeld was (zelfde vak en code), krijgt de vakafkorting die je eerder koos
    setRijen(oud => {
      const vorige = new Map((oud ?? []).map(r => [`${r.vak_naam}|${r.code}`, r]))
      return data.toetsen.map(t => ({ ...t, vak: vorige.get(`${t.vak_naam}|${t.code}`)?.vak ?? t.vak, _mee: true }))
    })
    setInfo({ schooljaar: data.schooljaar, studie: data.studie })
    setBron('nieuw'); setGewijzigd(true)
  }

  const zet = (i, veld, waarde) => {
    setRijen(rs => rs.map((r, j) => j === i ? { ...r, [veld]: waarde } : r))
    setGewijzigd(true)
  }
  // Alle toetsen van één vak dezelfde afkorting geven
  const zetVak = (vakNaam, waarde) => {
    setRijen(rs => rs.map(r => r.vak_naam === vakNaam ? { ...r, vak: waarde } : r))
    setGewijzigd(true)
  }

  async function opslaan() {
    setBezig('opslaan'); setFout(null)
    const lijst = rijen.filter(r => r._mee).map(({ _mee, id, school_id, document_id, leerjaar, created_at, ...r }) => r)
    const { data, error } = await supabase.rpc('pta_opslaan', { p_document: doc.id, p_toetsen: lijst })
    setBezig(null)
    if (error) { setFout(error.message); return }
    onKlaar?.(data, lijst.length)
  }

  // Per vak, in de volgorde van het PTA
  const perVak = useMemo(() => {
    const m = new Map()
    ;(rijen ?? []).forEach((r, i) => {
      if (alleenDitJaar && !r.dit_jaar) return
      const k = r.vak_naam || r.vak
      if (!m.has(k)) m.set(k, [])
      m.get(k).push([r, i])
    })
    return [...m.entries()]
  }, [rijen, alleenDitJaar])

  const aantalMee = (rijen ?? []).filter(r => r._mee).length
  const aantalDitJaar = (rijen ?? []).filter(r => r.dit_jaar).length

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={S.venster} onClick={e => e.stopPropagation()} role="dialog" aria-label={`Toetsen uit ${doc.bestandsnaam}`}>
        <div style={S.kop}>
          <div style={{ minWidth: 0 }}>
            <h2 style={S.titel}>Toetsen uit het PTA {doc.leerjaar}</h2>
            <div style={S.sub}>
              {doc.bestandsnaam}
              {info?.studie ? ` · ${info.studie}` : ''}{info?.schooljaar ? ` · schooljaar 20${info.schooljaar.replace('-', '-20')}` : ''}
            </div>
          </div>
          <button type="button" style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        <div style={S.balk}>
          {rijen && <span style={{ fontSize: 13.5 }}>{rijen.length} toetsen gevonden, waarvan <b>{aantalDitJaar}</b> voor dit schooljaar</span>}
          <label style={S.vink}>
            <input type="checkbox" checked={alleenDitJaar} onChange={e => setAlleenDitJaar(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
            Alleen dit schooljaar tonen
          </label>
          <span style={{ flex: 1 }} />
          {bron === 'opgeslagen' && (
            <button type="button" style={S.knopLicht} disabled={!!bezig} onClick={() => window.confirm('Opnieuw uit de PDF halen? Je aanpassingen in deze lijst gaan dan verloren (de vakafkortingen blijven).') && genereer()}>
              Opnieuw uit PDF halen
            </button>
          )}
        </div>

        <div style={S.inhoud}>
          {bezig === 'genereren' && <p style={S.leeg}>Het PTA wordt gelezen…</p>}
          {fout && <p style={S.fout}>{fout}</p>}
          {rijen && !bezig && rijen.length > 0 && (
            <p style={S.uitleg}>
              Controleer de lijst. De <b>vakafkorting</b> moet hetzelfde zijn als bij de leerlingen (bijvoorbeeld NE of WiA), anders vindt
              "Toets plannen" de toets niet. Toetsen met "dit jaar" uit zijn al eerder gemaakt (bijvoorbeeld in leerjaar 4) en worden niet voorgesteld.
            </p>
          )}

          {perVak.map(([vakNaam, lijst]) => (
            <div key={vakNaam} style={S.vak}>
              <div style={S.vakKop}>
                <span style={{ fontWeight: 700, fontSize: 14.5 }}>{vakNaam}</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#77756F' }}>
                  afkorting
                  <input style={{ ...S.input, width: 70, fontWeight: 700 }} value={lijst[0][0].vak} maxLength={40}
                    onChange={e => zetVak(lijst[0][0].vak_naam, e.target.value)} aria-label={`Vakafkorting ${vakNaam}`} />
                </label>
              </div>
              <table style={S.tabel}>
                <thead>
                  <tr>
                    <th style={{ ...S.th, width: 30 }} title="Meenemen">Mee</th>
                    <th style={{ ...S.th, width: 56 }}>Code</th>
                    <th style={S.th}>Omschrijving</th>
                    <th style={{ ...S.th, width: 110 }}>Moment</th>
                    <th style={{ ...S.th, width: 70 }}>Minuten</th>
                    <th style={{ ...S.th, width: 130 }}>Soort</th>
                    <th style={{ ...S.th, width: 56 }}>Weging</th>
                    <th style={{ ...S.th, width: 56 }}>Dit jaar</th>
                  </tr>
                </thead>
                <tbody>
                  {lijst.map(([r, i]) => (
                    <tr key={`${r.code}|${i}`} style={r._mee ? undefined : { opacity: 0.45 }}>
                      <td style={S.td}><input type="checkbox" checked={r._mee} onChange={e => zet(i, '_mee', e.target.checked)} aria-label={`${r.code} meenemen`} style={{ accentColor: '#2D82B5' }} /></td>
                      <td style={{ ...S.td, fontWeight: 600 }}>{r.code}</td>
                      <td style={S.td}>
                        <input style={S.input} value={r.omschrijving ?? ''} maxLength={400} onChange={e => zet(i, 'omschrijving', e.target.value)} title={r.leerstof ?? ''} aria-label={`Omschrijving ${r.code}`} />
                      </td>
                      <td style={{ ...S.td, color: '#55534E' }}>{r.moment ?? '–'}</td>
                      <td style={S.td}>
                        <input style={S.input} type="number" min={5} max={600} value={r.duur_minuten ?? ''} placeholder={r.duur_tekst ?? ''}
                          onChange={e => zet(i, 'duur_minuten', e.target.value === '' ? null : Number(e.target.value))} aria-label={`Minuten ${r.code}`} />
                      </td>
                      <td style={{ ...S.td, color: '#55534E' }}>{[r.soort, r.wijze && r.wijze !== r.soort ? r.wijze : null].filter(Boolean).join(' · ') || '–'}</td>
                      <td style={{ ...S.td, color: '#55534E' }}>{r.weging ?? '–'}</td>
                      <td style={S.td}><input type="checkbox" checked={!!r.dit_jaar} onChange={e => zet(i, 'dit_jaar', e.target.checked)} aria-label={`${r.code} dit schooljaar`} style={{ accentColor: '#2D82B5' }} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>

        <div style={S.voet}>
          <span style={{ fontSize: 13, color: '#77756F' }}>{rijen?.length ? `${aantalMee} van ${rijen.length} toetsen worden bewaard` : ''}</span>
          <span style={{ flex: 1 }} />
          <button type="button" style={S.knopGrijs} onClick={onClose} disabled={!!bezig}>Annuleren</button>
          <button type="button" style={S.knop} onClick={opslaan} disabled={!!bezig || !rijen?.length || (!gewijzigd && bron === 'opgeslagen')}>
            {bezig === 'opslaan' ? 'Opslaan…' : 'Opslaan'}
          </button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(30,31,34,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '32px 16px', overflowY: 'auto', zIndex: 200 },
  venster: { background: '#F7F6F3', borderRadius: 16, boxShadow: '0 10px 40px rgba(0,0,0,0.2)', width: 'min(1040px, 100%)', margin: 'auto 0', overflow: 'hidden', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' },
  kop: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '18px 22px 12px', background: '#fff' },
  titel: { fontSize: 19, fontWeight: 700, margin: 0, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 3, overflowWrap: 'anywhere' },
  sluit: { border: 0, background: 'none', cursor: 'pointer', color: '#77756F', padding: 4 },
  balk: { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '10px 22px', background: '#fff', borderBottom: '1.5px solid #E7E4DE' },
  vink: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, color: '#333' },
  inhoud: { padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: 14 },
  uitleg: { margin: 0, fontSize: 13, color: '#55534E', background: '#fff', border: '1px solid #E7E4DE', borderRadius: 10, padding: '10px 14px' },
  leeg: { margin: 0, fontSize: 14, color: '#77756F' },
  fout: { margin: 0, borderRadius: 10, padding: '10px 14px', fontSize: 13.5, background: '#FEF2F2', color: '#B91C1C' },
  vak: { background: '#fff', border: '1px solid #E7E4DE', borderRadius: 12, padding: '10px 12px', overflowX: 'auto' },
  vakKop: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 6 },
  tabel: { width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 720 },
  th: { textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: '#77756F', padding: '4px 6px', borderBottom: '1px solid #E7E4DE' },
  td: { padding: '4px 6px', borderBottom: '1px solid #F0EEE9', verticalAlign: 'middle' },
  input: { padding: '5px 8px', border: '1.5px solid #E7E4DE', borderRadius: 6, fontSize: 13, fontFamily: 'inherit', background: '#fff', boxSizing: 'border-box', width: '100%' },
  voet: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 22px', background: '#fff', borderTop: '1.5px solid #E7E4DE', position: 'sticky', bottom: 0 },
  knop: { padding: '8px 16px', borderRadius: 8, border: 'none', background: '#2D82B5', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  knopGrijs: { padding: '8px 16px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#EDEBE7', color: '#333', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  knopLicht: { padding: '6px 12px', borderRadius: 8, border: '1.5px solid #2D82B5', background: '#fff', color: '#2D82B5', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
}
