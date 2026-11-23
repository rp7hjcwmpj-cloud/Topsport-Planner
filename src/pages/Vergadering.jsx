import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import AppBar from '../components/AppBar'
import Icoon from '../components/Icoon'
import { getMonday, addDays, formatDate, getWeekDates, getWeekNumber } from '../lib/slots'
import { klasTekst } from '../lib/leerling'
import { leerlingFilter } from '../lib/toegang'

// 'YYYY-MM-DD' → Date in de eigen tijdzone
function parseLocalDate(iso) {
  const [j, m, d] = iso.split('-').map(Number)
  return new Date(j, m - 1, d)
}
const datumTekst = (iso) => parseLocalDate(iso)
  .toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

/**
 * Vergadering (Plan-it)
 * Zelfde opzet als Coachgesprek, zonder leerling: bovenaan de weekkiezer,
 * links "Nieuwe vergadering", rechts alle vergaderingen onder elkaar op datum.
 *
 * Twee soorten: een teamvergadering (zichtbaar voor alle coaches, coördinatoren
 * en beheerders) en een besloten vergadering (alleen voor de maker en de
 * gekozen deelnemers; de database dwingt dat af). In beide kun je leerlingen
 * toevoegen en per leerling een opmerking vastleggen, en de vergadering
 * afdrukken of als pdf opslaan.
 */
const SOORTEN = [
  { key: 'team',     label: 'Teamvergadering',     uitleg: 'Zichtbaar voor alle coaches en coördinatoren.' },
  { key: 'besloten', label: 'Besloten vergadering', uitleg: 'Alleen zichtbaar voor jou en de personen die je kiest.' },
]
const ROL = { coach: 'coach', coordinator: 'coördinator', admin: 'beheerder' }
export default function Vergadering() {
  const { user, userRole, effectiveSchoolId } = useAuth()
  const [teamleden, setTeamleden] = useState([])   // { user_id, naam, role }
  const [leerlingen, setLeerlingen] = useState([])
  const [kiesKlas, setKiesKlas]   = useState('')
  const [toonKiezer, setToonKiezer] = useState(false)
  const [afdruk, setAfdruk]       = useState(null)   // vergadering die wordt afgedrukt

  const [weekStart, setWeekStart] = useState(() => getMonday(new Date()))
  const [lijst, setLijst]         = useState([])
  const [laden, setLaden]         = useState(true)
  const [form, setForm]           = useState(null)     // { id?, datum, onderwerp, notities }
  const [bezig, setBezig]         = useState(false)
  const [fout, setFout]           = useState(null)
  const [wisId, setWisId]         = useState(null)

  const laad = () => {
    if (!effectiveSchoolId) return
    supabase.from('vergaderingen').select('id, datum, onderwerp, notities, gemaakt_door, gemaakt_door_naam, soort, deelnemers, inhoud')
      .eq('school_id', effectiveSchoolId).order('datum', { ascending: false }).order('created_at', { ascending: false })
      .then(({ data }) => { setLijst(data ?? []); setLaden(false) })
  }
  useEffect(laad, [effectiveSchoolId])

  // Teamleden (voor de deelnemers) en leerlingen (om te bespreken)
  useEffect(() => {
    if (!effectiveSchoolId) return
    supabase.rpc('vergader_teamleden', { p_school: effectiveSchoolId }).then(({ data }) => {
      // één regel per persoon, ook als iemand twee rollen heeft
      const uniek = new Map()
      ;(data ?? []).forEach(t => { if (!uniek.has(t.user_id)) uniek.set(t.user_id, t) })
      setTeamleden([...uniek.values()])
    })
    supabase.from('students').select('id, name, onderwijssoort, klass, year')
      .eq('school_id', effectiveSchoolId).order('name')
      .then(async ({ data }) => {
        // Een coördinator kiest alleen uit de gekoppelde klassen en leerlingen
        const mag = await leerlingFilter({ role: userRole?.role, userId: user?.id, schoolId: effectiveSchoolId })
        setLeerlingen((data ?? []).filter(mag))
      })
  }, [effectiveSchoolId])

  const naamVan = (id) => teamleden.find(t => t.user_id === id)?.naam ?? null
  const klassen = [...new Set(leerlingen.map(s => s.klass).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl', { numeric: true }))

  // Afdrukken (of opslaan als pdf via het afdrukvenster van de browser)
  useEffect(() => {
    if (!afdruk) return
    const na = () => setAfdruk(null)
    window.addEventListener('afterprint', na)
    const t = setTimeout(() => window.print(), 80)
    return () => { clearTimeout(t); window.removeEventListener('afterprint', na) }
  }, [afdruk])

  const weekNum        = getWeekNumber(weekStart)
  const weekEind       = formatDate(addDays(weekStart, 6))
  const weekBegin      = formatDate(weekStart)
  const weekRangeLabel = `${weekStart.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} – ${addDays(weekStart, 4).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`
  const vandaag        = formatDate(new Date())
  const inDezeWeek     = (iso) => iso >= weekBegin && iso <= weekEind
  // Nieuwe vergadering: vandaag als die in de gekozen week valt, anders de maandag
  const standaardDatum = getWeekDates(weekStart).some(d => formatDate(d) === vandaag) ? vandaag : weekBegin

  const nieuw   = () => {
    setFout(null); setToonKiezer(false)
    setForm({ datum: standaardDatum, onderwerp: '', notities: '', soort: 'team', deelnemers: [], besproken: [] })
  }
  const bewerk  = (v) => {
    setFout(null); setToonKiezer(false)
    setForm({
      id: v.id, datum: v.datum, onderwerp: v.onderwerp, notities: v.notities ?? '',
      soort: v.soort ?? 'team', deelnemers: v.deelnemers ?? [], maker: v.gemaakt_door,
      besproken: Array.isArray(v.inhoud?.leerlingen) ? v.inhoud.leerlingen : [],
    })
  }
  const wisselDeelnemer = (id) => setForm(f => ({
    ...f, deelnemers: f.deelnemers.includes(id) ? f.deelnemers.filter(d => d !== id) : [...f.deelnemers, id],
  }))
  const voegLeerlingToe = (s) => setForm(f => f.besproken.some(b => b.student_id === s.id) ? f : ({
    ...f, besproken: [...f.besproken, { student_id: s.id, naam: s.name, klas: klasTekst(s) || '', opmerking: '' }],
  }))
  const zetOpmerking = (id, tekst) => setForm(f => ({
    ...f, besproken: f.besproken.map(b => b.student_id === id ? { ...b, opmerking: tekst } : b),
  }))
  const haalLeerlingWeg = (id) => setForm(f => ({ ...f, besproken: f.besproken.filter(b => b.student_id !== id) }))
  // Het formulier zoals het nu is, als vergadering (voor afdrukken zonder eerst op te slaan)
  const alsVergadering = (f) => ({
    datum: f.datum, onderwerp: f.onderwerp || 'Vergadering', notities: f.notities, soort: f.soort,
    deelnemers: f.deelnemers, gemaakt_door: f.maker ?? user?.id, inhoud: { leerlingen: f.besproken },
  })
  const sluit   = () => { if (!bezig) setForm(null) }

  async function bewaar() {
    if (!form.onderwerp.trim()) { setFout('Vul een onderwerp in.'); return }
    if (!form.datum) { setFout('Kies een datum.'); return }
    if (form.soort === 'besloten' && form.deelnemers.filter(d => d !== user?.id).length === 0) {
      setFout('Kies minstens één deelnemer voor een besloten vergadering.'); return
    }
    setBezig(true); setFout(null)
    const rij = {
      datum: form.datum, onderwerp: form.onderwerp.trim().slice(0, 200),
      notities: form.notities.trim() || null, updated_at: new Date().toISOString(),
      soort: form.soort,
      deelnemers: form.soort === 'besloten' ? form.deelnemers : [],
      inhoud: { leerlingen: form.besproken.map(b => ({ ...b, opmerking: (b.opmerking ?? '').trim() })) },
    }
    const { error } = form.id
      ? await supabase.from('vergaderingen').update(rij).eq('id', form.id)
      : await supabase.from('vergaderingen').insert({
          ...rij, school_id: effectiveSchoolId,
          gemaakt_door_naam: user?.user_metadata?.full_name || user?.email?.split('@')[0] || null,
        })
    setBezig(false)
    if (error) { setFout('Opslaan is niet gelukt. Probeer het opnieuw.'); return }
    // Laat de week van de opgeslagen vergadering zien
    setWeekStart(getMonday(parseLocalDate(form.datum)))
    setForm(null)
    laad()
  }

  async function verwijder(id) {
    await supabase.from('vergaderingen').delete().eq('id', id)
    setWisId(null)
    laad()
  }

  return (
    <div style={S.page}>
      {/* ══ 1. Schoolbalk ══════════════════════════════════════════════════ */}
      <AppBar product="plan_it" backTo="/" />

      {/* ══ 2. Weekkiezer ══════════════════════════════════════════════════ */}
      <div style={S.weekBar}>
        <div style={S.weekBarSide} />
        <div style={S.weekPill}>
          <button onClick={() => setWeekStart(d => addDays(d, -7))} title="Vorige week" style={S.weekArrowBtn}>←</button>
          <div style={S.weekCenter}>
            <div style={S.weekNumBadge}>Week {weekNum}</div>
            <div style={S.weekRange}>{weekRangeLabel}</div>
          </div>
          <button onClick={() => setWeekStart(d => addDays(d, 7))} title="Volgende week" style={S.weekArrowBtn}>→</button>
        </div>
        <div style={S.weekBarSide}>
          <button onClick={() => setWeekStart(getMonday(new Date()))} style={S.todayBtn}>Vandaag</button>
        </div>
      </div>

      {/* ══ 3. Twee schermen naast elkaar ═══════════════════════════════════ */}
      <div style={S.columns}>

        {/* ── Links: nieuwe vergadering ── */}
        <div style={S.panel}>
          <div style={S.panelHeader}>
            <span style={S.panelTitle}>Nieuwe vergadering</span>
            <button onClick={nieuw} title="Nieuwe vergadering" aria-label="Nieuwe vergadering" style={S.plusBtn}>+</button>
          </div>
          <div style={S.panelBody}>
            <p style={S.panelHint}>
              Klik op <b>+</b> om een vergadering vast te leggen in <b>week {weekNum}</b>.
            </p>
          </div>
        </div>

        {/* ── Rechts: alle vergaderingen, op datum ── */}
        <div style={S.panel}>
          <div style={S.panelHeader}>
            <span style={S.panelTitle}>Alle vergaderingen</span>
            <span style={S.panelCount}>{lijst.length}</span>
          </div>
          <div style={S.panelBody}>
            {laden && <div style={S.panelHint}>Laden…</div>}
            {!laden && lijst.length === 0 && <p style={S.panelHint}>Er zijn nog geen vergaderingen vastgelegd.</p>}
            <div style={S.lijst}>
              {lijst.map(v => (
                <div key={v.id} style={{ ...S.chip, ...(inDezeWeek(v.datum) ? S.chipDezeWeek : {}) }}>
                  <div style={S.chipInfo}>
                    <span style={S.chipNaam}>
                      {v.onderwerp}
                      <span style={{ ...S.soortLabel, ...(v.soort === 'besloten' ? S.soortBesloten : {}) }}>
                        {v.soort === 'besloten' ? 'Besloten' : 'Team'}
                      </span>
                    </span>
                    <span style={S.chipMeta}>
                      {datumTekst(v.datum)} · week {getWeekNumber(parseLocalDate(v.datum))}
                      {v.gemaakt_door_naam ? ` · ${v.gemaakt_door_naam}` : ''}
                    </span>
                  </div>
                  <div style={S.chipActies}>
                    {wisId === v.id ? (
                      <>
                        <button style={S.kleinBtn} onClick={() => setWisId(null)}>Annuleren</button>
                        <button style={{ ...S.kleinBtn, ...S.kleinRood }} onClick={() => verwijder(v.id)}>Verwijderen</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => setAfdruk(v)} title="Afdrukken of opslaan als pdf" style={S.iconBtn}><Icoon naam="print" /></button>
                        <button onClick={() => bewerk(v)} title="Openen of bewerken" style={S.iconBtn}><Icoon naam="potlood" /></button>
                        <button onClick={() => setWisId(v.id)} title="Verwijderen" style={S.iconBtn}><Icoon naam="prullenbak" /></button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ══ 4. Vergaderformulier ════════════════════════════════════════════ */}
      {form && (
        <div style={S.modalOverlay} onClick={sluit}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>
            <div style={S.modalHeader}>
              <div>
                <div style={S.modalTitle}><Icoon naam="vergadering" /> {form.id ? 'Vergadering' : 'Nieuwe vergadering'}</div>
                {form.datum && <div style={S.modalSub}>Week {getWeekNumber(parseLocalDate(form.datum))}</div>}
              </div>
              <button style={S.modalClose} onClick={sluit} disabled={bezig} aria-label="Sluiten"><Icoon naam="sluit" /></button>
            </div>

            <div style={S.modalBody}>
              {/* Soort vergadering */}
              <div style={S.veld}>
                <span style={S.formLabel}>Soort vergadering</span>
                <div style={S.keuze}>
                  {SOORTEN.map(k => (
                    <button key={k.key} type="button" onClick={() => setForm(f => ({ ...f, soort: k.key }))}
                      style={{ ...S.keuzeBtn, ...(form.soort === k.key ? S.keuzeAan : {}) }}>{k.label}</button>
                  ))}
                </div>
                <span style={S.klein}>{SOORTEN.find(k => k.key === form.soort)?.uitleg}</span>
              </div>

              {/* Deelnemers van een besloten vergadering */}
              {form.soort === 'besloten' && (
                <div style={S.veld}>
                  <span style={S.formLabel}>Deelnemers</span>
                  <div style={S.deelnemers}>
                    {teamleden.filter(t => t.user_id !== (form.maker ?? user?.id)).map(t => {
                      const aan = form.deelnemers.includes(t.user_id)
                      return (
                        <button key={t.user_id} type="button" onClick={() => wisselDeelnemer(t.user_id)}
                          aria-pressed={aan} style={{ ...S.deelnemer, ...(aan ? S.keuzeAan : {}) }}>
                          {aan && <Icoon naam="vink" size={13} />} {t.naam} <span style={S.rol}>{ROL[t.role] ?? t.role}</span>
                        </button>
                      )
                    })}
                    {teamleden.length <= 1 && <span style={S.klein}>Er zijn geen andere teamleden om te kiezen.</span>}
                  </div>
                </div>
              )}

              <div style={S.rij}>
                <label style={{ ...S.veld, flex: '0 0 170px' }}>
                  <span style={S.formLabel}>Datum</span>
                  <input type="date" style={S.formInput} value={form.datum}
                    onChange={e => setForm(f => ({ ...f, datum: e.target.value }))} />
                </label>
                <label style={{ ...S.veld, flex: 1 }}>
                  <span style={S.formLabel}>Onderwerp</span>
                  <input style={S.formInput} value={form.onderwerp} maxLength={200} autoFocus
                    placeholder="Bijvoorbeeld: teamoverleg topsport"
                    onChange={e => setForm(f => ({ ...f, onderwerp: e.target.value }))} />
                </label>
              </div>
              <label style={S.veld}>
                <span style={S.formLabel}>Notities</span>
                <textarea style={{ ...S.formInput, minHeight: 130, resize: 'vertical' }} value={form.notities}
                  placeholder="Wat is er besproken en afgesproken?"
                  onChange={e => setForm(f => ({ ...f, notities: e.target.value }))} />
              </label>
              {/* Leerlingen bespreken */}
              <div style={S.veld}>
                <div style={S.kopRij}>
                  <span style={S.formLabel}>Besproken leerlingen</span>
                  <button type="button" onClick={() => setToonKiezer(t => !t)} style={S.plusKlein}
                    title="Leerling toevoegen" aria-label="Leerling toevoegen" aria-expanded={toonKiezer}>+</button>
                </div>

                {toonKiezer && (
                  <div style={S.kiezer}>
                    <select style={S.formInput} value={kiesKlas} onChange={e => setKiesKlas(e.target.value)} aria-label="Klas">
                      <option value="">Alle klassen</option>
                      {klassen.map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                    <div style={S.kiezerLijst}>
                      {leerlingen.filter(s => !kiesKlas || s.klass === kiesKlas).map(s => {
                        const erbij = form.besproken.some(b => b.student_id === s.id)
                        return (
                          <button key={s.id} type="button" disabled={erbij} onClick={() => voegLeerlingToe(s)}
                            style={{ ...S.kiezerRegel, ...(erbij ? { opacity: 0.4, cursor: 'default' } : {}) }}>
                            <strong>{s.name}</strong>
                            {klasTekst(s) && <span style={S.klein}> · {klasTekst(s)}</span>}
                            {erbij && <span style={S.klein}> · toegevoegd</span>}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {form.besproken.length === 0 && !toonKiezer && (
                  <span style={S.klein}>Klik op + om een leerling aan deze vergadering toe te voegen.</span>
                )}
                {form.besproken.map(b => (
                  <div key={b.student_id} style={S.besproken}>
                    <div style={S.besprokenKop}>
                      <span><strong>{b.naam}</strong>{b.klas && <span style={S.klein}> · {b.klas}</span>}</span>
                      <button type="button" style={S.iconBtn} onClick={() => haalLeerlingWeg(b.student_id)}
                        title="Leerling uit de vergadering halen" aria-label={`${b.naam} uit de vergadering halen`}>
                        <Icoon naam="sluit" />
                      </button>
                    </div>
                    <textarea style={{ ...S.formInput, minHeight: 60, resize: 'vertical' }} value={b.opmerking}
                      placeholder={`Opmerking over ${b.naam}`} maxLength={2000}
                      onChange={e => zetOpmerking(b.student_id, e.target.value)} />
                  </div>
                ))}
              </div>

              {fout && <p style={S.fout}>{fout}</p>}
            </div>

            <div style={S.modalFooter}>
              <button style={S.cancelBtn} onClick={() => setAfdruk(alsVergadering(form))} disabled={bezig}
                title="Afdrukken of opslaan als pdf">
                <Icoon naam="print" /> Afdrukken / pdf
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={S.cancelBtn} onClick={sluit} disabled={bezig}>Annuleren</button>
                <button style={S.saveBtn} onClick={bewaar} disabled={bezig}>{bezig ? 'Opslaan…' : 'Opslaan'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ 5. Afdruk (ook voor opslaan als pdf) ════════════════════════════ */}
      {afdruk && createPortal(
        <div id="print-vergadering">
          <style>{PRINT_CSS}</style>
          <div className="pv-kop">
            <div>
              <div className="pv-titel">{afdruk.onderwerp}</div>
              <div className="pv-meta">
                {afdruk.soort === 'besloten' ? 'Besloten vergadering' : 'Teamvergadering'} · {datumTekst(afdruk.datum)} · week {getWeekNumber(parseLocalDate(afdruk.datum))}
              </div>
            </div>
            <div className="pv-bron">2Scool Plan-it</div>
          </div>
          {afdruk.soort === 'besloten' && (
            <p className="pv-regel"><b>Deelnemers:</b>{' '}
              {[afdruk.gemaakt_door, ...(afdruk.deelnemers ?? [])].filter((id, i, a) => id && a.indexOf(id) === i)
                .map(id => naamVan(id)).filter(Boolean).join(', ') || '–'}
            </p>
          )}
          {afdruk.notities && (
            <>
              <h2 className="pv-h">Notities</h2>
              <p className="pv-tekst">{afdruk.notities}</p>
            </>
          )}
          {(afdruk.inhoud?.leerlingen ?? []).length > 0 && (
            <>
              <h2 className="pv-h">Besproken leerlingen</h2>
              <table className="pv-tabel">
                <thead><tr><th style={{ width: '32%' }}>Leerling</th><th>Opmerking</th></tr></thead>
                <tbody>
                  {afdruk.inhoud.leerlingen.map(b => (
                    <tr key={b.student_id}>
                      <td><b>{b.naam}</b>{b.klas ? <><br /><span>{b.klas}</span></> : null}</td>
                      <td className="pv-tekst">{b.opmerking || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}

const PRINT_CSS = `
@media screen { #print-vergadering { display: none; } }
@media print {
  @page { size: A4 portrait; margin: 16mm; }
  body > *:not(#print-vergadering) { display: none !important; }
  #print-vergadering { display: block; font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; color: #1E1F22; font-size: 12px; }
  #print-vergadering * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
  .pv-kop { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px;
    border-bottom: 2px solid #D9D6D0; padding-bottom: 8px; margin-bottom: 12px; }
  .pv-titel { font-size: 22px; font-weight: 800; }
  .pv-meta { font-size: 12px; color: #2D82B5; font-weight: 700; margin-top: 2px; }
  .pv-bron { font-size: 10px; color: #A8A59F; white-space: nowrap; }
  .pv-regel { margin: 0 0 10px; }
  .pv-h { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #1E1F22; margin: 16px 0 6px; }
  .pv-tekst { white-space: pre-wrap; margin: 0; line-height: 1.5; }
  .pv-tabel { width: 100%; border-collapse: collapse; }
  .pv-tabel th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; color: #1E1F22;
    background: #F7F6F3; border: 1px solid #E7E4DE; padding: 5px 8px; }
  .pv-tabel td { border: 1px solid #E7E4DE; padding: 6px 8px; vertical-align: top; }
  .pv-tabel td span { color: #666; font-size: 11px; }
  .pv-tabel tr { break-inside: avoid; }
}
`

// Zelfde vormgeving als Coachgesprek
const S = {
  page: {
    display: 'flex', flexDirection: 'column', minHeight: '100vh',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
    backgroundColor: '#F7F6F3',
  },
  weekBar: { display: 'flex', alignItems: 'center', padding: '10px 20px', backgroundColor: '#F7F6F3', gap: 12 },
  weekBarSide: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' },
  weekPill: {
    display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, padding: '6px 10px',
    background: '#2D82B5',
    borderRadius: 12, boxShadow: '0 2px 10px rgba(45,130,181,0.25)',
  },
  weekArrowBtn: {
    width: 32, height: 32, borderRadius: 8,
    border: 'none', backgroundColor: 'rgba(255,255,255,0.18)',
    fontSize: 15, fontWeight: 700, cursor: 'pointer', color: '#fff', fontFamily: 'inherit',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  weekCenter: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, minWidth: 150 },
  weekNumBadge: {
    fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
    color: '#2D82B5', backgroundColor: '#fff', padding: '2px 10px',
    borderRadius: 100, border: '1.5px solid #fff',
  },
  weekRange: { fontSize: 14, fontWeight: 500, color: '#fff' },
  todayBtn: {
    padding: '8px 14px', border: '2px solid #2D82B5', borderRadius: 8,
    backgroundColor: '#2D82B5', color: '#fff',
    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  columns: { flex: 1, display: 'flex', gap: 20, flexWrap: 'wrap', padding: '20px', alignItems: 'flex-start' },
  panel: {
    flex: '1 1 380px', minWidth: 320,
    backgroundColor: '#fff', borderRadius: 16,
    border: '1px solid #F3D2A6', boxShadow: '0 1px 2px rgba(30,31,34,.04), 0 10px 30px rgba(30,31,34,.05)', overflow: 'hidden',
  },
  panelHeader: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '14px 18px', borderBottom: '1.5px solid #F7F6F3',
    background: 'linear-gradient(135deg, #F4F8FB 0%, #EEF4F9 100%)',
  },
  panelTitle: { fontSize: 15, fontWeight: 800, color: '#1E1F22' },
  panelCount: {
    fontSize: 12, fontWeight: 800, color: '#2D82B5',
    backgroundColor: '#E5EFF6', border: '1px solid #D6E6F1', borderRadius: 100, padding: '2px 10px',
  },
  plusBtn: {
    width: 34, height: 34, borderRadius: '50%',
    border: 'none', background: '#2D82B5',
    color: '#fff', fontSize: 20, fontWeight: 700, lineHeight: 1,
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 2px 8px rgba(45,130,181,0.35)',
  },
  panelBody: { padding: 18 },
  panelHint: { fontSize: 13, color: '#77756F', lineHeight: 1.5, margin: 0 },
  lijst: { display: 'flex', flexDirection: 'column', gap: 10 },
  chip: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    gap: 10, padding: '10px 14px', borderRadius: 14,
    backgroundColor: '#fff', border: '1.5px solid #E7E4DE',
  },
  // Vergaderingen in de gekozen week vallen op
  chipDezeWeek: { backgroundColor: '#F4F8FB', borderColor: '#D6E6F1' },
  chipInfo: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  chipNaam: { fontSize: 14, fontWeight: 700, color: '#1E1F22', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  chipMeta: { fontSize: 11, color: '#77756F' },
  chipActies: { display: 'flex', gap: 4, flexShrink: 0, alignItems: 'center' },
  iconBtn: {
    width: 28, height: 28, borderRadius: '50%', border: 'none',
    background: '#fff', cursor: 'pointer', fontSize: 13,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  kleinBtn: {
    border: '1.5px solid #E7E4DE', background: '#fff', borderRadius: 6, padding: '3px 9px',
    fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  kleinRood: { background: '#DC3545', borderColor: '#DC3545', color: '#fff' },

  modalOverlay: {
    position: 'fixed', inset: 0, zIndex: 100, backgroundColor: 'rgba(0,0,0,0.45)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
  },
  modal: {
    border: '1px solid #F3D2A6',
    backgroundColor: '#fff', borderRadius: 16, boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
    display: 'flex', flexDirection: 'column', maxHeight: '90vh', width: '100%', maxWidth: 680,
  },
  modalHeader: {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
    gap: 12, padding: '20px 24px 16px', borderBottom: '2px solid #F7F6F3',
  },
  modalTitle: { fontSize: 17, fontWeight: 700, color: '#1E1F22', marginBottom: 4 },
  modalSub: { fontSize: 13, color: '#77756F' },
  modalClose: {
    width: 32, height: 32, borderRadius: 8, flexShrink: 0,
    border: '2px solid #E7E4DE', background: '#fff',
    fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#666',
  },
  modalBody: { overflowY: 'auto', flex: 1, padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 },
  modalFooter: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, padding: '14px 24px', borderTop: '2px solid #F7F6F3',
  },
  rij: { display: 'flex', gap: 14, flexWrap: 'wrap' },
  keuze: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  keuzeBtn: {
    flex: '1 1 180px', padding: '8px 10px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 13.5, fontWeight: 700, color: '#666', cursor: 'pointer', fontFamily: 'inherit',
  },
  keuzeAan: { borderColor: '#2D82B5', background: '#E5EFF6', color: '#2D82B5' },
  klein: { fontSize: 12, color: '#77756F', fontWeight: 400 },
  deelnemers: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  deelnemer: {
    padding: '5px 11px', borderRadius: 100, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 13, fontWeight: 700, color: '#444', cursor: 'pointer', fontFamily: 'inherit',
    display: 'inline-flex', alignItems: 'center', gap: 5,
  },
  rol: { fontSize: 11, fontWeight: 600, color: '#A8A59F' },
  kopRij: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  plusKlein: {
    width: 26, height: 26, borderRadius: '50%', border: 'none',
    background: '#2D82B5', color: '#fff',
    fontSize: 17, fontWeight: 700, lineHeight: 1, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  kiezer: { display: 'flex', flexDirection: 'column', gap: 6, border: '1.5px solid #D6E6F1', borderRadius: 10, padding: 10, background: '#F4F8FB' },
  kiezerLijst: { maxHeight: 180, overflowY: 'auto', display: 'flex', flexDirection: 'column', background: '#fff', borderRadius: 8, border: '1px solid #EDEBE7' },
  kiezerRegel: {
    textAlign: 'left', border: 'none', borderBottom: '1px solid #EDEBE7', background: 'none', padding: '7px 10px',
    fontSize: 13.5, fontFamily: 'inherit', cursor: 'pointer', color: '#1E1F22',
  },
  besproken: { display: 'flex', flexDirection: 'column', gap: 5, border: '1.5px solid #E7E4DE', borderRadius: 10, padding: '8px 10px' },
  besprokenKop: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 14 },
  soortLabel: {
    marginLeft: 8, fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em',
    color: '#2D82B5', background: '#E5EFF6', border: '1px solid #D6E6F1', borderRadius: 100, padding: '1px 7px',
    verticalAlign: 'middle',
  },
  soortBesloten: { color: '#3B6FB0', background: '#EAF1FA', borderColor: '#C7D9F0' },
  veld: { display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 },
  formLabel: { fontSize: 10, fontWeight: 800, color: '#77756F', textTransform: 'uppercase', letterSpacing: '0.05em' },
  formInput: {
    border: '1.5px solid #E7E4DE', borderRadius: 8, padding: '7px 10px',
    fontSize: 14, fontFamily: 'inherit', color: '#1E1F22', width: '100%', boxSizing: 'border-box',
  },
  fout: { color: '#C0392B', fontSize: 13, margin: 0 },
  cancelBtn: {
    padding: '9px 18px', borderRadius: 9, border: '1.5px solid #E7E4DE',
    background: '#fff', fontSize: 13, fontWeight: 700, color: '#444', cursor: 'pointer', fontFamily: 'inherit',
  },
  saveBtn: {
    padding: '9px 22px', borderRadius: 9, border: 'none',
    background: '#2D82B5', color: '#fff',
    fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
}
