import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { datumKort } from '../lib/verlof'
import {
  STANDAARD_LENGTES, toetsNotitie, leesToetsNotitie, uurNaam, slotTijden, naarMinuten, naarTijd, naarTijdVeld,
  urenVoorToets, laadDag, beginVanToets, bewaarToets, verwijderToets, ruimToetsenlijstOp,
} from '../lib/toets'
import Icoon from './Icoon'

const ANDERS = '__anders__'

/**
 * Toets inplannen of wijzigen (planner: bewerkstand of het potloodje op de
 * toetskaart, toetslokaal). Een bestaande toets kan ook naar een andere datum:
 * dan verdwijnt hij van de oude dag, en schuift de rij in de toetsenlijst mee.
 * Vak, onderwerp, begintijd, duur (een van de toetslengtes uit Instellingen)
 * en PTA ja of nee. De toets hoeft niet op een lesuur te beginnen: hij komt in
 * elk uur dat hij raakt.
 * Na het opslaan krijgt de leerling altijd een mail van noreply@2scool.nl
 * (edge function toets-mail); optioneel ook een docent van het gekozen vak, en
 * optioneel met de afspraak voor in de agenda.
 */
export default function ToetsModal({ leerling, schoolId, datum, slot, onGewijzigd, onClose }) {
  const vakken = leerling?.vakken ?? []

  const [laden, setLaden]         = useState(true)
  const [bestaand, setBestaand]   = useState(false)
  const [vak, setVak]             = useState(vakken[0] ?? ANDERS)
  const [vakAnders, setVakAnders] = useState('')
  const [onderwerp, setOnderwerp] = useState('')
  const [begin, setBegin]         = useState(naarTijdVeld(slotTijden(slot).van))
  const [nieuweDatum, setNieuweDatum] = useState(datum)   // herplannen naar een andere dag
  const [oudVak, setOudVak]       = useState(null)
  const [minuten, setMinuten]     = useState(null)
  const [pta, setPta]             = useState(false)
  const [lengtes, setLengtes]     = useState([])
  const [docentMail, setDocentMail] = useState(false)
  const [docent, setDocent]       = useState(null)   // null = de eerste docent van het vak
  const [afspraak, setAfspraak]   = useState(true)
  // Echte Outlook-uitnodiging (Accepteren/Weigeren) in plaats van een agendabestand
  const [uitnodiging, setUitnodiging] = useState(false)
  const [ontvangers, setOntvangers] = useState([])
  const [bezig, setBezig]         = useState(false)
  const [fout, setFout]           = useState(null)
  const [mailFout, setMailFout]   = useState(null)   // opgeslagen, maar de mail is niet (helemaal) verstuurd

  // De toets die er al staat, de toetslengtes van de school en de docenten
  useEffect(() => {
    let actief = true
    Promise.all([
      laadDag(leerling.id, datum),
      supabase.from('toets_lengtes').select('naam, minuten').eq('school_id', schoolId).order('minuten').order('naam'),
      supabase.rpc('toets_ontvangers', { p_school: schoolId }),
    ]).then(([dag, { data: ingesteld }, { data: wie }]) => {
      if (!actief) return
      const lijst = ingesteld?.length ? ingesteld : STANDAARD_LENGTES
      const entry = dag?.[slot.id]
      const toets = entry?.color === 'yellow'
      const oud = toets ? leesToetsNotitie(entry.note) : null
      const duur = toets ? entry.toets_minuten ?? oud?.minuten ?? null : null
      if (toets) {
        setBestaand(true)
        if (oud) {
          setVak(vakken.includes(oud.vak) ? oud.vak : ANDERS)
          setVakAnders(vakken.includes(oud.vak) ? '' : oud.vak)
          setOnderwerp(oud.onderwerp)
          setPta(oud.pta)
        }
        setBegin(beginVanToets(dag, slot.id) ?? begin)
        setOudVak(oud?.vak ?? null)
      }
      // Een bestaande toets met een lengte die niet meer is ingesteld, blijft kiesbaar
      setLengtes(duur && !lijst.some(l => l.minuten === duur) ? [...lijst, { naam: `${duur} min`, minuten: duur }] : lijst)
      setMinuten(duur ?? lijst[0].minuten)
      setOntvangers(wie ?? [])
      setLaden(false)
    })
    return () => { actief = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leerling.id, datum, slot.id, schoolId])

  const gekozenVak = (vak === ANDERS ? vakAnders : vak).trim()
  // Alleen docenten die het gekozen vak geven
  const vakDocenten = ontvangers.filter(o => o.role === 'docent'
    && o.vakken?.some(v => v.trim().toLowerCase() === gekozenVak.toLowerCase()))
  const gekozenDocent = vakDocenten.find(o => o.email === docent) ?? vakDocenten[0] ?? null

  const uren = begin && minuten ? urenVoorToets(begin, minuten) : []
  const eind = begin && minuten ? naarTijd(naarMinuten(begin) + minuten) : null

  async function bewaar() {
    if (!gekozenVak) { setFout('Kies of vul een vak in.'); return }
    if (!begin) { setFout('Vul een begintijd in.'); return }
    if (!nieuweDatum) { setFout('Kies een datum.'); return }
    setBezig(true); setFout(null)
    const verplaatst = bestaand && nieuweDatum !== datum
    const note = toetsNotitie({ vak: gekozenVak, onderwerp, minuten, pta })
    // Naar een andere dag: eerst op de nieuwe dag zetten, dan pas van de oude dag halen
    const uit = await bewaarToets({
      studentId: leerling.id, datum: nieuweDatum, bestaandSlotId: bestaand && !verplaatst ? slot.id : null, begin, minuten, note,
    })
    if (uit.fout) { setBezig(false); setFout(uit.fout); return }
    if (verplaatst) await verwijderToets({ studentId: leerling.id, datum, slotId: slot.id })
    // De toets in de toetsenlijst (blokkenschema, PTA) schuift mee
    if (bestaand) {
      let q = supabase.from('toetsen_import').update({
        datum: nieuweDatum, gepland_datum: nieuweDatum, gepland_slot: uit.slotId,
        tijdstip: naarTijd(naarMinuten(begin)), duur_minuten: minuten,
      }).eq('student_id', leerling.id).eq('gepland_datum', datum).eq('status', 'gepland')
      if (oudVak) q = q.eq('vak', oudVak)
      await q
    }
    onGewijzigd?.()

    const { data, error } = await supabase.functions.invoke('toets-mail', {
      body: {
        studentId: leerling.id, datum: nieuweDatum, slotId: uit.slotId, afspraak, uitnodiging: afspraak && uitnodiging,
        docentEmail: docentMail && gekozenDocent ? gekozenDocent.email : undefined,
      },
    })
    setBezig(false)
    if (error || !data?.ok) {
      const reden = data?.overgeslagen?.length ? ` (${data.overgeslagen.join('; ')})` : ''
      setMailFout(`De toets is opgeslagen, maar de mail is niet naar iedereen verstuurd${reden}.`)
      return
    }
    onClose()
  }

  async function verwijder() {
    setBezig(true)
    await verwijderToets({ studentId: leerling.id, datum, slotId: slot.id })
    // Ook uit de toetsenlijst (en dus weer open in het PTA-overzicht)
    await ruimToetsenlijstOp(leerling.id, [datum])
    setBezig(false)
    onGewijzigd?.()
    onClose()
  }

  return (
    <div style={S.overlay} onClick={() => !bezig && onClose()}>
      <div style={S.modal} onClick={e => e.stopPropagation()}>
        <div style={S.kop}>
          <div>
            <div style={S.titel}><Icoon naam="toets" /> Toets {bestaand ? 'wijzigen of herplannen' : 'inplannen'}</div>
            <div style={S.sub}>
              {[leerling.name, leerling.klass, datumKort(datum)].filter(Boolean).join(' · ')}
            </div>
          </div>
          <button style={S.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>

        {laden ? <div style={S.body}><p style={S.hint}>Laden…</p></div> : (
        <div style={S.body}>
          <label style={S.veld}>
            <span style={S.label}>Vak</span>
            <select style={S.input} value={vak} onChange={e => { setVak(e.target.value); setDocent(null) }}>
              {vakken.map(v => <option key={v} value={v}>{v}</option>)}
              <option value={ANDERS}>Ander vak…</option>
            </select>
          </label>
          {vak === ANDERS && (
            <input style={S.input} value={vakAnders} onChange={e => setVakAnders(e.target.value)}
              placeholder="Naam van het vak" maxLength={40} aria-label="Ander vak" autoFocus />
          )}

          <label style={S.veld}>
            <span style={S.label}>Onderwerp</span>
            <input style={S.input} value={onderwerp} onChange={e => setOnderwerp(e.target.value)}
              placeholder="Bijvoorbeeld: hoofdstuk 3 en 4" maxLength={120} />
          </label>

          <div style={S.rij2}>
            {bestaand && (
              <label style={{ ...S.veld, flex: '0 0 160px' }}>
                <span style={S.label}>Datum</span>
                <input type="date" style={S.input} value={nieuweDatum} onChange={e => setNieuweDatum(e.target.value)} />
              </label>
            )}
            <label style={{ ...S.veld, flex: '0 0 130px' }}>
              <span style={S.label}>Begintijd</span>
              <input type="time" style={S.input} value={begin} onChange={e => setBegin(e.target.value)} />
            </label>
            <label style={{ ...S.veld, flex: 1 }}>
              <span style={S.label}>Duur</span>
              <select style={S.input} value={minuten ?? ''} onChange={e => setMinuten(Number(e.target.value))}>
                {lengtes.map(l => (
                  <option key={`${l.naam}|${l.minuten}`} value={l.minuten}>
                    {l.naam}{l.naam.includes(String(l.minuten)) ? '' : ` (${l.minuten} min)`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {eind && (
            <p style={S.hint}>
              {uren.length === 0
                ? 'Op dit tijdstip is er geen uur in de planner.'
                : `Tot ${eind} · in de planner: ${uren.map(u => uurNaam(u).toLowerCase()).join(', ')}`}
            </p>
          )}

          <label style={S.vink}>
            <input type="checkbox" checked={pta} onChange={e => setPta(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
            Dit is een PTA-toets
          </label>

          <div style={S.mailBlok}>
            <span style={S.label}>Mail</span>
            <p style={{ ...S.hint, color: '#444' }}>{leerling.name} krijgt altijd een mail van noreply@2scool.nl met de gegevens van de toets.</p>
            <label style={{ ...S.vink, ...(vakDocenten.length ? {} : { color: '#A8A59F', cursor: 'default' }) }}>
              <input type="checkbox" checked={docentMail && vakDocenten.length > 0} disabled={vakDocenten.length === 0}
                onChange={e => setDocentMail(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
              Ook de docent {gekozenVak || 'van het vak'} mailen
            </label>
            {vakDocenten.length === 0 && gekozenVak && (
              <p style={S.hint}>Er is geen docent met het vak {gekozenVak}. Docenten geven hun vakken op bij Beschikbaarheid.</p>
            )}
            {docentMail && vakDocenten.length > 0 && (
              <select style={S.input} value={gekozenDocent?.email ?? ''} onChange={e => setDocent(e.target.value)} aria-label={`Docent ${gekozenVak}`}>
                {vakDocenten.map(o => <option key={o.email} value={o.email}>{o.naam} · {o.email}</option>)}
              </select>
            )}
            <label style={S.vink}>
              <input type="checkbox" checked={afspraak} onChange={e => setAfspraak(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
              Agenda-afspraak meesturen
            </label>
            {afspraak && (
              <label style={S.vink}>
                <input type="checkbox" checked={uitnodiging} onChange={e => setUitnodiging(e.target.checked)} style={{ accentColor: '#2D82B5' }} />
                Als Outlook-uitnodiging (met Accepteren/Weigeren)
              </label>
            )}
          </div>

          {fout && <p style={S.fout}>{fout}</p>}
          {mailFout && <p style={S.fout} role="alert">{mailFout}</p>}
        </div>
        )}

        {mailFout ? (
          <div style={S.voet}>
            <button style={S.bewaar} onClick={onClose}>Sluiten</button>
          </div>
        ) : (
        <div style={S.voet}>
          {bestaand && <button style={S.verwijder} onClick={verwijder} disabled={bezig}>Toets verwijderen</button>}
          <button style={S.annuleer} onClick={onClose} disabled={bezig}>Annuleren</button>
          <button style={S.bewaar} onClick={bewaar} disabled={bezig || laden || uren.length === 0}>{bezig ? 'Opslaan…' : 'Opslaan'}</button>
        </div>
        )}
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
    backgroundColor: '#fff', borderRadius: 14, width: '100%', maxWidth: 480,
    maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.18)', fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  kop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '18px 22px 12px', borderBottom: '1px solid #EDEBE7' },
  titel: { fontSize: 18, fontWeight: 800, color: '#1E1F22' },
  sub: { fontSize: 13, color: '#77756F', marginTop: 4 },
  sluit: { border: 'none', background: 'none', fontSize: 18, color: '#A8A59F', cursor: 'pointer' },
  body: { padding: '14px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
  veld: { display: 'flex', flexDirection: 'column', gap: 4 },
  rij2: { display: 'flex', gap: 12, flexWrap: 'wrap' },
  mailBlok: { display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', background: '#F7F6F3', border: '1px solid #EDEBE7', borderRadius: 10 },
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
  hint: { fontSize: 12, color: '#77756F', margin: 0 },
  vink: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: '#1E1F22', cursor: 'pointer' },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  voet: { display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 22px 16px', borderTop: '1px solid #EDEBE7' },
  verwijder: {
    marginRight: 'auto', padding: '8px 12px', border: 'none', background: 'none', color: '#C0392B',
    fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  annuleer: {
    padding: '8px 16px', border: '1.5px solid #E7E4DE', borderRadius: 8, background: '#fff',
    fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  bewaar: {
    padding: '8px 20px', border: 'none', borderRadius: 8, background: '#2D82B5', color: '#fff',
    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
