import { useEffect, useRef, useState } from 'react'
import { supabase, api } from '../lib/supabase'
import Icoon from './Icoon'

export const PTA_LEERJAREN = ['T3', 'T4', 'H4', 'H5', 'V4', 'V5', 'V6']
const MAX_MB = 15

const grootteTekst = (bytes) => bytes == null ? '' : bytes < 1048576
  ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1048576).toFixed(1)} MB`

/**
 * PTA's per leerjaar (Instellingen, onder de vakkenkiezer).
 * Per leerjaar één of meer PDF's toevoegen, openen of verwijderen. De
 * bestanden staan in de database; alleen medewerkers van de school kunnen ze openen.
 */
export default function PtaBeheer({ schoolId }) {
  const [docs, setDocs]   = useState([])
  const [bezig, setBezig] = useState(null)      // leerjaar waarvoor wordt geüpload
  const [fout, setFout]   = useState(null)
  const [wisId, setWisId] = useState(null)      // bevestiging voor verwijderen
  const kiezers = useRef({})

  const laad = () =>
    supabase.from('pta_documenten').select('*').eq('school_id', schoolId).order('bestandsnaam')
      .then(({ data }) => setDocs(data ?? []))
  useEffect(() => { if (schoolId) laad() }, [schoolId])

  async function voegToe(leerjaar, bestanden) {
    setFout(null)
    const lijst = [...bestanden]
    const geenPdf = lijst.find(b => b.type !== 'application/pdf')
    const teGroot = lijst.find(b => b.size > MAX_MB * 1048576)
    if (geenPdf) { setFout(`"${geenPdf.name}" is geen PDF.`); return }
    if (teGroot) { setFout(`"${teGroot.name}" is groter dan ${MAX_MB} MB.`); return }

    setBezig(leerjaar)
    for (const bestand of lijst) {
      // Het bestand gaat als base64 naar de API en wordt in de database bewaard
      const base64 = await new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result).split(',')[1])
        r.onerror = reject
        r.readAsDataURL(bestand)
      })
      const res = await api('bestand', { body: { leerjaar, bestandsnaam: bestand.name.slice(0, 200), contentType: 'application/pdf', base64 } })
      if (res.error) { setFout(`"${bestand.name}" kon niet worden opgeslagen.`); break }
    }
    setBezig(null)
    laad()
  }

  async function open(doc) {
    setFout(null)
    const res = await api(`bestand?id=${encodeURIComponent(doc.id)}`, { method: 'GET', raw: true })
    if (!res.ok) { setFout('Het bestand kon niet worden geopend.'); return }
    const url = URL.createObjectURL(await res.blob())
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  async function verwijder(doc) {
    setFout(null)
    const { error } = await supabase.from('pta_documenten').delete().eq('id', doc.id)
    if (error) { setFout('Verwijderen is niet gelukt.'); return }
    setWisId(null)
    laad()
  }

  return (
    <div>
      <p style={S.uitleg}>
        Voeg per leerjaar het PTA toe als PDF (maximaal {MAX_MB} MB per bestand). Meerdere bestanden per leerjaar kan.
      </p>
      {fout && <p style={S.fout}>{fout}</p>}

      <div style={S.lijst}>
        {PTA_LEERJAREN.map(lj => {
          const eigen = docs.filter(d => d.leerjaar === lj)
          return (
            <div key={lj} style={S.rij}>
              <span style={S.leerjaar}>{lj}</span>
              <div style={S.bestanden}>
                {eigen.length === 0 && <span style={S.leeg}>Nog geen PTA toegevoegd</span>}
                {eigen.map(d => (
                  <div key={d.id} style={S.bestand}>
                    <button type="button" style={S.naam} onClick={() => open(d)} title="PDF openen">
                      {d.bestandsnaam}
                    </button>
                    <span style={S.grootte}>{grootteTekst(d.grootte)}</span>
                    {wisId === d.id ? (
                      <>
                        <button type="button" style={S.klein} onClick={() => setWisId(null)}>Annuleren</button>
                        <button type="button" style={{ ...S.klein, ...S.kleinRood }} onClick={() => verwijder(d)}>Verwijderen</button>
                      </>
                    ) : (
                      <button type="button" style={S.icoonBtn} onClick={() => setWisId(d.id)}
                        title="PDF verwijderen" aria-label={`${d.bestandsnaam} verwijderen`}>
                        <Icoon naam="prullenbak" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <input type="file" accept="application/pdf" multiple hidden
                ref={el => { kiezers.current[lj] = el }}
                onChange={e => { voegToe(lj, e.target.files); e.target.value = '' }} />
              <button type="button" style={S.toevoegen} disabled={bezig !== null}
                onClick={() => kiezers.current[lj]?.click()}>
                {bezig === lj ? 'Bezig…' : '+ PDF toevoegen'}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const S = {
  uitleg: { margin: '0 0 14px', fontSize: 13, color: '#77756F' },
  fout: { margin: '0 0 12px', fontSize: 13, color: '#C0392B' },
  lijst: { display: 'flex', flexDirection: 'column' },
  rij: { display: 'flex', alignItems: 'flex-start', gap: 14, padding: '10px 0', borderBottom: '1px solid #EDEBE7' },
  leerjaar: {
    width: 44, flexShrink: 0, textAlign: 'center', fontSize: 14, fontWeight: 800, color: '#2D82B5',
    background: '#E5EFF6', border: '1.5px solid #D6E6F1', borderRadius: 8, padding: '4px 0',
  },
  bestanden: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 3 },
  leeg: { fontSize: 13, color: '#A8A59F' },
  bestand: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  naam: {
    border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit',
    fontSize: 14, fontWeight: 600, color: '#1E1F22', textDecoration: 'underline', textAlign: 'left',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
  },
  grootte: { fontSize: 12, color: '#A8A59F', flexShrink: 0 },
  icoonBtn: { border: 'none', background: 'none', cursor: 'pointer', fontSize: 15, padding: '0 4px', flexShrink: 0 },
  klein: {
    border: '1.5px solid #E7E4DE', background: '#fff', borderRadius: 6, padding: '2px 8px',
    fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
  },
  kleinRood: { background: '#DC3545', borderColor: '#DC3545', color: '#fff' },
  toevoegen: {
    flexShrink: 0, border: '1.5px solid #2D82B5', background: 'transparent', color: '#2D82B5',
    borderRadius: 8, padding: '5px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
}
