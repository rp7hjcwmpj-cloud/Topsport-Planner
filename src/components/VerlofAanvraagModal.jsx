import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatDate } from '../lib/slots'
import {
  VERLOF_REDENEN, VERLOF_STATUS, LESUREN, redenLabel, periodeTekst, toetsenInVerlof, toetsTekst,
} from '../lib/verlof'
import Icoon from './Icoon'

/**
 * Verlof aanvragen — alleen voor de leerling zelf.
 * De leerling kiest "afwezig van" en "afwezig tot en met": bij elk een datum
 * en de hele dag of een lesuur (vanaf uur … / tot en met uur …), plus een reden
 * en eventueel een toelichting. Staat er in die uren een toets gepland, dan komt
 * er een waarschuwing; aanvragen kan dan nog steeds.
 * Onderaan staan de eigen aanvragen met hun status.
 */
export default function VerlofAanvraagModal({ leerling, schoolId, onClose, namens = false }) {
  // namens: een begeleider voert verlof in voor deze leerling; het is meteen goedgekeurd
  // (weekplanning-app: "Verlof invoeren voor een leerling")
  const vandaag = formatDate(new Date())
  const [van, setVan]           = useState(vandaag)
  const [tot, setTot]           = useState(vandaag)
  const [vanafUur, setVanafUur] = useState('')   // '' = hele dag, anders 1..10
  const [totUur, setTotUur]     = useState('')
  const [reden, setReden]       = useState('wedstrijd')
  const [toelichting, setToelichting] = useState('')
  const [toetsen, setToetsen]   = useState([])   // [{ date, slot_id }]
  const [mijn, setMijn]         = useState([])
  const [bezig, setBezig]       = useState(false)
  const [fout, setFout]         = useState(null)
  const [klaar, setKlaar]       = useState(null)

  const laadMijn = () =>
    supabase.from('verlof_aanvragen').select('*').eq('student_id', leerling.id)
      .order('created_at', { ascending: false }).limit(15)
      .then(({ data }) => setMijn(data ?? []))
  useEffect(() => { laadMijn() }, [leerling.id])

  const aanvraag = {
    datum_van: van, datum_tot: tot,
    vanaf_uur: vanafUur ? Number(vanafUur) : null,
    tot_uur: totUur ? Number(totUur) : null,
  }
  const urenKloppen = van !== tot || (aanvraag.vanaf_uur ?? 1) <= (aanvraag.tot_uur ?? 10)
  const geldig = !!van && !!tot && tot >= van && urenKloppen

  // Staat er een toets (statuskleur "Toets") in de gekozen dagen en uren?
  useEffect(() => {
    if (!geldig) { setToetsen([]); return }
    let actief = true
    supabase.from('schedule_entries').select('date, slot_id')
      .eq('student_id', leerling.id).eq('color', 'yellow').gte('date', van).lte('date', tot)
      .then(({ data }) => { if (actief) setToetsen(toetsenInVerlof(aanvraag, data ?? [])) })
    return () => { actief = false }
  }, [leerling.id, van, tot, vanafUur, totUur, geldig])

  async function verstuur() {
    if (!geldig) return
    setBezig(true); setFout(null); setKlaar(null)
    if (namens) {
      const { data, error } = await supabase.rpc('verlof_invoeren', {
        p_student: leerling.id, p_van: van, p_tot: tot, p_vanaf_uur: aanvraag.vanaf_uur, p_tot_uur: aanvraag.tot_uur,
        p_reden: reden, p_toelichting: toelichting.trim() || null,
      })
      setBezig(false)
      if (error) { setFout(`Het verlof kon niet worden ingevoerd: ${error.message}`); return }
      setKlaar(data?.toets_herplannen
        ? 'Het verlof staat in de planner. Er staat een toets in deze periode: die is blijven staan en moet nog worden herpland.'
        : 'Het verlof staat in de planner.')
      setToelichting(''); setVanafUur(''); setTotUur('')
      laadMijn()
      window.dispatchEvent(new Event('verlof-gewijzigd'))
      return
    }
    const { error } = await supabase.from('verlof_aanvragen').insert({
      school_id: schoolId, student_id: leerling.id,
      ...aanvraag,
      reden, toelichting: toelichting.trim() || null,
    })
    setBezig(false)
    if (error) { setFout('Je aanvraag kon niet worden verstuurd. Probeer het opnieuw.'); return }
    setKlaar('Je aanvraag is verstuurd. Je coach of coördinator beoordeelt hem.')
    setToelichting(''); setVanafUur(''); setTotUur('')
    laadMijn()
  }

  async function trekIn(id) {
    const { error } = await supabase.rpc('verlof_intrekken', { p_id: id })
    if (error) setFout('Intrekken is niet gelukt.')
    laadMijn()
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.kop}>
          <div>
            <div style={S.titel}><Icoon naam="hand" /> {namens ? `Verlof invoeren${leerling.name ? ` – ${leerling.name}` : ''}` : 'Verlof aanvragen'}</div>
            <div style={S.sub}>{namens
              ? 'Het verlof wordt meteen goedgekeurd en in de planner gezet. Toetsen blijven staan en kun je daarna herplannen.'
              : 'Voor een wedstrijd, toernooi of extra training. Je coach of coördinator beoordeelt je aanvraag.'}</div>
          </div>
          <button style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        <div style={S.body}>
          <span style={S.label}>Afwezig van</span>
          <div style={S.rij2}>
            <input type="date" style={S.input} value={van} min={namens ? undefined : vandaag} aria-label="Afwezig van, datum"
              onChange={e => { setVan(e.target.value); if (tot < e.target.value) setTot(e.target.value) }} />
            <select style={S.input} value={vanafUur} onChange={e => setVanafUur(e.target.value)} aria-label="Afwezig van, uur">
              <option value="">Hele dag</option>
              {LESUREN.map(u => {
                const nr = u.id.slice(1)
                return <option key={u.id} value={nr}>Vanaf uur {nr} ({u.time.split('–')[0]})</option>
              })}
            </select>
          </div>

          <span style={S.label}>Afwezig tot en met</span>
          <div style={S.rij2}>
            <input type="date" style={S.input} value={tot} min={van || vandaag} aria-label="Afwezig tot en met, datum"
              onChange={e => setTot(e.target.value)} />
            <select style={S.input} value={totUur} onChange={e => setTotUur(e.target.value)} aria-label="Afwezig tot en met, uur">
              <option value="">Hele dag</option>
              {LESUREN.map(u => {
                const nr = u.id.slice(1)
                return <option key={u.id} value={nr}>Tot en met uur {nr} ({u.time.split('–')[1]})</option>
              })}
            </select>
          </div>
          {!urenKloppen && <p style={S.fout}>Het laatste uur ligt vóór het eerste uur.</p>}

          <label style={S.veld}>
            <span style={S.label}>Reden</span>
            <select style={S.input} value={reden} onChange={e => setReden(e.target.value)}>
              {VERLOF_REDENEN.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </label>

          <label style={S.veld}>
            <span style={S.label}>Toelichting</span>
            <textarea style={{ ...S.input, minHeight: 64, resize: 'vertical' }} value={toelichting} maxLength={300}
              onChange={e => setToelichting(e.target.value)}
              placeholder="Bijvoorbeeld: NK in Arnhem, vertrek om 11:00" />
          </label>

          {toetsen.length > 0 && (
            <div style={S.waarschuwing} role="alert">
              <strong>Let op: er staat een toets gepland.</strong>
              <div>
                {toetsen.map(toetsTekst).join(' · ')}
              </div>
              <div>{namens ? 'De toets blijft staan en moet daarna opnieuw worden ingepland.' : 'Je kunt je aanvraag gewoon versturen. Bij goedkeuring moet de toets wel opnieuw worden ingepland.'}</div>
            </div>
          )}

          {fout && <p style={S.fout}>{fout}</p>}
          {klaar && <p style={S.klaar}>{klaar}</p>}

          {mijn.length > 0 && (
            <>
              <div style={S.tussenkop}>{namens ? 'Verlof van deze leerling' : 'Mijn aanvragen'}</div>
              <div style={S.lijst}>
                {mijn.map(a => {
                  const st = VERLOF_STATUS[a.status]
                  return (
                    <div key={a.id} style={S.regel}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700 }}>{periodeTekst(a)}</div>
                        <div style={S.klein}>{redenLabel(a.reden)}{a.toelichting ? ` – ${a.toelichting}` : ''}</div>
                        {a.status === 'goedgekeurd' && a.beoordeeld_door_naam && (
                          <div style={S.klein}>Goedgekeurd door {a.beoordeeld_door_naam}</div>
                        )}
                        {a.toets_verplaatst_door_naam && (
                          <div style={S.klein}>Toets verplaatst door {a.toets_verplaatst_door_naam}</div>
                        )}
                        {a.status === 'goedgekeurd' && a.toets_herplannen && (
                          <div style={{ ...S.klein, color: '#92400E', fontWeight: 700 }}>Je toets wordt nog opnieuw ingepland.</div>
                        )}
                        {a.opmerking_begeleider && <div style={S.klein}>Opmerking: {a.opmerking_begeleider}</div>}
                      </div>
                      <div style={S.regelRechts}>
                        <span style={{ ...S.status, background: st.bg, color: st.fg }}>{st.label}</span>
                        {a.status === 'aangevraagd' && !namens && (
                          <button type="button" style={S.intrek} onClick={() => trekIn(a.id)}>Intrekken</button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>

        <div style={S.voet}>
          <button style={S.annuleer} onClick={onClose} disabled={bezig}>Sluiten</button>
          <button style={{ ...S.verstuur, ...(geldig ? {} : { opacity: 0.5 }) }} onClick={verstuur} disabled={bezig || !geldig}>
            {bezig ? 'Bezig…' : namens ? 'Verlof invoeren' : 'Aanvraag versturen'}
          </button>
        </div>
      </div>
    </div>
  )
}

const S = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.35)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 520,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  kop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '18px 22px 12px', borderBottom: '1px solid #EDEBE7' },
  titel: { fontSize: 18, fontWeight: 800, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 4 },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  body: { padding: '14px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
  rij2: { display: 'flex', gap: 12 },
  veld: { display: 'flex', flexDirection: 'column', gap: 4, flex: 1 },
  label: { fontSize: 12, fontWeight: 700, color: '#666' },
  input: {
    padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', outline: 'none', background: '#fff', width: '100%', boxSizing: 'border-box',
  },
  keuze: { display: 'flex', gap: 8 },
  keuzeBtn: {
    flex: 1, padding: '8px 10px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 13.5, fontWeight: 700, color: '#666', cursor: 'pointer', fontFamily: 'inherit',
  },
  keuzeAan: { borderColor: '#2D82B5', background: '#E5EFF6', color: '#2D82B5' },
  uren: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  uurBtn: {
    width: 38, height: 34, borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 13.5, fontWeight: 700, color: '#666', cursor: 'pointer', fontFamily: 'inherit',
  },
  waarschuwing: {
    background: '#FFF7E0', border: '1.5px solid #FFC107', borderRadius: 10, padding: '10px 12px',
    fontSize: 13, color: '#6B4E00', display: 'flex', flexDirection: 'column', gap: 3,
  },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  klaar: { color: '#065F46', fontSize: 13, fontWeight: 700, margin: 0 },
  tussenkop: { fontSize: 13, fontWeight: 800, color: '#1E1F22', marginTop: 6 },
  lijst: { border: '1px solid #EDEBE7', borderRadius: 10 },
  regel: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '9px 12px', borderBottom: '1px solid #EDEBE7', fontSize: 13.5 },
  regelRechts: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 },
  klein: { fontSize: 12, color: '#77756F' },
  status: { fontSize: 11, fontWeight: 700, borderRadius: 100, padding: '2px 9px', whiteSpace: 'nowrap' },
  intrek: { border: 'none', background: 'none', color: '#C0392B', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', padding: 0 },
  voet: { display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 22px 16px', borderTop: '1px solid #EDEBE7' },
  annuleer: {
    padding: '8px 16px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
    fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  verstuur: {
    padding: '8px 20px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
