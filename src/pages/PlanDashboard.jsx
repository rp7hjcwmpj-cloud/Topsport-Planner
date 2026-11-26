import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { COLORS, COLOR_ORDER, SCHOOL_SLOTS, addDays, formatDate } from '../lib/slots'
import { klasTekst } from '../lib/leerling'
import { leesToetsNotitie } from '../lib/toets'
import { datumKort, periodeTekst, redenLabel, VERLOF_OPEN_LIJST, toonVerlofVenster } from '../lib/verlof'
import Icoon from '../components/Icoon'
import PlanItNav from '../components/PlanItNav'
import VerlofTeller from '../components/VerlofTeller'
import GroepsWijziging from '../components/GroepsWijziging'
import Toetslokaal from '../components/Toetslokaal'
import { leerlingFilter } from '../lib/toegang'
import ZiekTegel from '../components/ZiekTegel'
import VerlofAanvraagModal from '../components/VerlofAanvraagModal'
import logoPlanit from '../assets/logo-planit.png'
import { Plus } from 'lucide-react'
import './PlanDashboard.css'

const LESUREN = SCHOOL_SLOTS.filter(s => s.kind === 'lesson')
// Klaskeuze bij Aanwezigheid vandaag
const KLAS_KEUZE = 'planit_aanwezigheid_klas'
const GEEN_KLAS = '__geen__'
const uurNr = (slotId) => Number(slotId.slice(1))

// Alle rijen ophalen, ook als het er meer zijn dan één pagina (1000)
async function haalAlles(maakQuery) {
  const rijen = []
  for (let van = 0; ; van += 1000) {
    const { data, error } = await maakQuery().range(van, van + 999)
    if (error || !data) break
    rijen.push(...data)
    if (data.length < 1000) break
  }
  return rijen
}

// [3, 4, 5, 8] → "uur 3–5, 8"
function urenTekst(nrs) {
  const s = [...nrs].sort((a, b) => a - b)
  const delen = []
  for (let i = 0; i < s.length; i++) {
    let j = i
    while (s[j + 1] === s[j] + 1) j++
    delen.push(i === j ? `${s[i]}` : `${s[i]}–${s[j]}`)
    i = j
  }
  return `uur ${delen.join(', ')}`
}

// Opeenvolgende toetsuren van één leerling op één dag met dezelfde opmerking zijn één toets
function groepeerToetsen(regels) {
  const gesorteerd = [...regels].sort((a, b) =>
    a.date.localeCompare(b.date) || uurNr(a.slot_id) - uurNr(b.slot_id) || a.student_id.localeCompare(b.student_id))
  const toetsen = []
  for (const r of gesorteerd) {
    const vorige = toetsen.findLast(t => t.student_id === r.student_id && t.date === r.date)
    if (vorige && vorige.note === (r.note ?? null) && vorige.uren.at(-1) + 1 === uurNr(r.slot_id)) vorige.uren.push(uurNr(r.slot_id))
    else toetsen.push({ student_id: r.student_id, date: r.date, note: r.note ?? null, uren: [uurNr(r.slot_id)] })
  }
  return toetsen
}

// Welk lesuur is het nu? (null buiten de lestijden)
function huidigLesuur() {
  const nu = new Date()
  const minuten = nu.getHours() * 60 + nu.getMinutes()
  const naarMin = (t) => { const [u, m] = t.split(':').map(Number); return u * 60 + m }
  return LESUREN.find(s => {
    const [van, tot] = s.time.split('–')
    return minuten >= naarMin(van) && minuten < naarMin(tot)
  }) ?? null
}

/**
 * Startscherm van Plan-it: een dashboard in plaats van losse knoppen.
 * Begeleiders zien de toetsen en de aanwezigheid van vandaag voor de hele
 * school; een leerling of ouder ziet de eigen dag en de eigen toetsen.
 * Daaronder de onderdelen van Plan-it als grote tegels.
 */
export default function PlanDashboard({ role, isAdmin, isEnabled, navigate, onBack, orgNaam, orgLogo, email, onSignOut }) {
  const { user: gebruiker, userRole, effectiveSchoolId } = useAuth()
  const eigenLeerling = ['leerling', 'ouder'].includes(role) ? userRole?.student_id ?? null : null
  const persoonlijk = ['leerling', 'ouder'].includes(role)

  const vandaag = formatDate(new Date())
  const totEnMet = formatDate(addDays(new Date(), 7))

  const [leerlingen, setLeerlingen] = useState([])
  const [vandaagRegels, setVandaagRegels] = useState([])
  const [toetsRegels, setToetsRegels] = useState([])
  const [geladen, setGeladen] = useState(false)
  const [docenten, setDocenten] = useState([])     // docenten per lesuur, vandaag
  // Open verlofaanvragen en toetsen die nog herpland moeten worden (van de verlofteller)
  // Wat deze gebruiker mag, volgt uit de rechten van de functie (Instellingen → Rollen)
  const { heeftRecht } = useAuth()
  const magVerlof        = heeftRecht('verlof_beoordelen')
  const magAanwezigheid  = heeftRecht('aanwezigheid')
  const magGroep         = heeftRecht('planner_bewerken')
  const magCoachgesprek  = heeftRecht('coachgesprek')
  const magVergadering   = heeftRecht('vergadering')
  const magInstellingen  = heeftRecht('instellingen')
  const magLeerlingen    = heeftRecht('leerlingen_beheren')
  const magToetslokaal   = heeftRecht('toetslokaal')
  const magPlanner       = role === 'leerling' || heeftRecht('planner_bekijken')
  // Lesplanners: het werkblad van de docent (de superadmin ziet het ook, om mee te kijken en te testen)
  const magLesplanners = heeftRecht('lesplanners')
  const [verlof, setVerlof] = useState([])
  const [toonGroep, setToonGroep] = useState(false)   // planning van meerdere leerlingen wijzigen
  const [verlofVoor, setVerlofVoor] = useState(null)  // null | 'kies' | leerling: verlof invoeren namens de leerling
  const [ververs, setVervers] = useState(0)
  const [toonToetslokaal, setToonToetslokaal] = useState(false)
  // Aanwezigheid die de coach doorgeeft: per leerling true (geweest) of false (niet geweest)
  const [geweest, setGeweest] = useState({})
  useEffect(() => {
    if (!effectiveSchoolId || persoonlijk) return
    let actief = true
    haalAlles(() => supabase.from('aanwezigheid').select('student_id, aanwezig')
      .eq('datum', vandaag).order('student_id'))
      .then(rijen => { if (actief) setGeweest(Object.fromEntries(rijen.map(r => [r.student_id, r.aanwezig]))) })
    return () => { actief = false }
  }, [effectiveSchoolId, persoonlijk, vandaag])

  // Klik: leeg → geweest → niet geweest → leeg
  async function wisselGeweest(studentId) {
    const oud = geweest[studentId]
    const nieuw = oud === undefined ? true : oud === true ? false : undefined
    setGeweest(g => { const n = { ...g }; nieuw === undefined ? delete n[studentId] : (n[studentId] = nieuw); return n })
    const { error } = nieuw === undefined
      ? await supabase.from('aanwezigheid').delete().eq('student_id', studentId).eq('datum', vandaag)
      : await supabase.from('aanwezigheid').upsert(
          { student_id: studentId, datum: vandaag, aanwezig: nieuw, updated_at: new Date().toISOString() },
          { onConflict: 'student_id,datum' })
    if (error) setGeweest(g => { const n = { ...g }; oud === undefined ? delete n[studentId] : (n[studentId] = oud); return n })
  }
  useEffect(() => {
    const neem = (e) => setVerlof(e.detail ?? [])
    window.addEventListener(VERLOF_OPEN_LIJST, neem)
    return () => window.removeEventListener(VERLOF_OPEN_LIJST, neem)
  }, [])


  useEffect(() => {
    if (!effectiveSchoolId || (persoonlijk && !eigenLeerling)) { setGeladen(true); return }
    let actief = true
    const basis = (kolommen) => {
      // De API geeft alleen regels van leerlingen die deze gebruiker mag zien
      let q = supabase.from('schedule_entries').select(kolommen).like('slot_id', 'u%')
      if (eigenLeerling) q = q.eq('student_id', eigenLeerling)
      return q
    }
    Promise.all([
      supabase.from('students').select('id, name, onderwijssoort, klass, year')
        .eq('school_id', effectiveSchoolId).order('name'),
      haalAlles(() => basis('student_id, slot_id, color').eq('date', vandaag).order('student_id').order('slot_id')),
      haalAlles(() => basis('student_id, date, slot_id, note').eq('color', 'yellow')
        .gte('date', vandaag).lte('date', totEnMet).order('date').order('student_id').order('slot_id')),
    ]).then(async ([{ data: stu }, dag, toetsen]) => {
      // Een coördinator ziet hier alleen de gekoppelde klassen en leerlingen
      const mag = await leerlingFilter({ role, userId: gebruiker?.id, schoolId: effectiveSchoolId })
      if (!actief) return
      const zichtbaar = (eigenLeerling ? (stu ?? []).filter(s => s.id === eigenLeerling) : stu ?? []).filter(mag)
      const ids = new Set(zichtbaar.map(s => s.id))
      setLeerlingen(zichtbaar)
      setVandaagRegels(dag.filter(r => ids.has(r.student_id)))
      setToetsRegels(toetsen.filter(r => ids.has(r.student_id)))
      setGeladen(true)
    })
    return () => { actief = false }
  }, [effectiveSchoolId, eigenLeerling, persoonlijk, vandaag, totEnMet, ververs])

  // Docenten van vandaag uit Zermelo, per lesuur.
  // Medewerkers zien de lessen van de docenten die bij Instellingen → Zermelo
  // gekozen zijn; een leerling alleen de lessen aan de eigen klas.
  const weekdag = (new Date().getDay() + 6) % 7          // 0 = maandag … 6 = zondag
  useEffect(() => {
    if (!effectiveSchoolId || weekdag > 4) return
    let actief = true
    const vraag = persoonlijk
      ? (eigenLeerling && role === 'leerling' ? supabase.rpc('zermelo_voor_leerling', { p_student: eigenLeerling, p_van: vandaag, p_tot: vandaag }) : null)
      : supabase.rpc('zermelo_docenten_op_dag', { p_datum: vandaag })
    vraag?.then(({ data }) => {
      if (!actief || !data) return
      setDocenten(data)
    })
    return () => { actief = false }
  }, [effectiveSchoolId, persoonlijk, eigenLeerling, role, weekdag, vandaag])
  const docentenPerUur = useMemo(() => {
    const map = {}
    docenten.forEach(r => { (map[r.slot_id] ??= []).push(r) })
    return map
  }, [docenten])

  const naam = useMemo(() => Object.fromEntries(leerlingen.map(s => [s.id, s])), [leerlingen])
  const toetsen = useMemo(() => groepeerToetsen(toetsRegels), [toetsRegels])
  const toetsenVandaag = toetsen.filter(t => t.date === vandaag)
  const toetsenLater   = toetsen.filter(t => t.date > vandaag)

  // Aanwezigheid vandaag, per leerling: { u1: 'green', … }
  const perLeerling = useMemo(() => {
    const map = {}
    vandaagRegels.forEach(r => { if (r.color) (map[r.student_id] ??= {})[r.slot_id] = r.color })
    return map
  }, [vandaagRegels])
  const nuUur = huidigLesuur()
  // Aanwezigheid per klas bekijken: '' = alle klassen, GEEN_KLAS = leerlingen zonder klas.
  // De keuze blijft bewaard in deze browser.
  const klassen = useMemo(
    () => [...new Set(leerlingen.map(s => s.klass).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl', { numeric: true })),
    [leerlingen])
  const zonderKlas = leerlingen.some(s => !s.klass)
  const [klasKeuze, setKlasKeuze] = useState(() => localStorage.getItem(KLAS_KEUZE) ?? '')
  const kiesKlas = (k) => { setKlasKeuze(k); k ? localStorage.setItem(KLAS_KEUZE, k) : localStorage.removeItem(KLAS_KEUZE) }
  // Een bewaarde klas die er (voor deze gebruiker) niet meer is, telt als alle klassen
  const klas = klasKeuze === GEEN_KLAS ? (zonderKlas ? GEEN_KLAS : '') : klassen.includes(klasKeuze) ? klasKeuze : ''
  const getoond = useMemo(
    () => klas === '' ? leerlingen : leerlingen.filter(s => klas === GEEN_KLAS ? !s.klass : s.klass === klas),
    [leerlingen, klas])
  // Hoeveel leerlingen zijn er in het lesuur van nu aanwezig?
  const nuAanwezig = useMemo(
    () => nuUur ? getoond.filter(s => perLeerling[s.id]?.[nuUur.id] === 'green').length : 0,
    [getoond, perLeerling, nuUur])
  // Voor hoeveel leerlingen moet de coach de aanwezigheid nog doorgeven?
  const nogDoorgeven = getoond.filter(s => geweest[s.id] === undefined).length

  const naarPlanner = (studentId) => navigate(studentId ? `/week?leerling=${studentId}` : '/week')
  const nu = new Date()
  const dagNaam = nu.toLocaleDateString('nl-NL', { weekday: 'long' })
  const datumLang = `${dagNaam[0].toUpperCase()}${dagNaam.slice(1)} ${nu.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}`
  const nuNr = nuUur ? uurNr(nuUur.id) : null
  const nuTekst = nuUur ? <><b>Nu · {nuUur.label.toLowerCase()}</b>&nbsp; {nuUur.time}</>
    : nu.getHours() < 9 ? 'Nog voor het eerste uur' : 'Geen lesuur op dit moment'

  const toetsRegel = (t, metDatum) => {
    const info = leesToetsNotitie(t.note)
    const s = naam[t.student_id]
    return (
      <button key={`${t.student_id}|${t.date}|${t.uren[0]}`} type="button" className="pn-r" onClick={() => naarPlanner(t.student_id)}>
        <span className={`pn-chip ${metDatum ? 'c-or' : 'c-am'}`}>{metDatum ? `${datumKort(t.date)} · ` : ''}{urenTekst(t.uren)}</span>
        <span className="pn-nm">
          {persoonlijk ? null : (s?.name ?? 'Leerling')}
          <small>
            {info ? `${info.vak}${info.onderwerp ? ` – ${info.onderwerp}` : ''} · ${info.minuten} min${info.pta ? ' · PTA' : ''}` : t.note || 'Toets'}
          </small>
        </span>
      </button>
    )
  }


  return (
    <div className="pn">
      <div className="pn-app">
        <header className="pn-top">
          <span className="pn-brand" aria-label="Weekplanning">
            <img src={logoPlanit} alt="Weekplanning" />
          </span>
          {orgNaam && (
            <span className="pn-school">{orgLogo ? <img src={orgLogo} alt="" /> : <b>{initialen(orgNaam)}</b>}<span>{orgNaam}</span></span>
          )}
          {/* Snelkoppelingen naar de onderdelen, Instellingen en Uitloggen (ook op de andere Plan-it-pagina's) */}
          <PlanItNav />
        </header>

        <section className="pn-hero">
          <div>
            <div className="pn-eyebrow">Vandaag · week {weekNr(nu)}</div>
            <h1>{datumLang}</h1>
            <div className="pn-uren">
              <div className="pn-strip" aria-hidden="true">
                {LESUREN.map(u => {
                  const n = uurNr(u.id)
                  return <i key={u.id} className={n === nuNr ? 'now' : nuNr && n < nuNr ? 'past' : ''} />
                })}
              </div>
              <span>{nuTekst}</span>
            </div>
          </div>
          <div className="pn-hero-r">
            <VerlofTeller />
          </div>
        </section>

        <section className={`pn-dash${persoonlijk ? ' pn-dash-p' : ''}`}>
          <article className="pn-tile t-toets" aria-label="Toetsen">
            <div className="pn-th">
              <span className="pn-ic"><Icoon naam="toets" kleur="currentColor" size={18} /></span>
              <div className="pn-grow">
                <h2>{persoonlijk ? 'Mijn toetsen' : 'Toetsen vandaag'}</h2>
                <p>{!geladen ? 'Laden…'
                  : toetsenVandaag.length === 0 ? 'Vandaag geen toetsen'
                  : `${toetsenVandaag.length} toets${toetsenVandaag.length === 1 ? '' : 'en'} vandaag`}</p>
              </div>
              {/* Toetslokaal: dagoverzicht per lesuur met plekken en surveillanten */}
              {magToetslokaal && (
                <button type="button" className="pn-ib" onClick={() => setToonToetslokaal(true)}
                  title="Toetslokaal openen" aria-label="Toetslokaal openen">
                  <Icoon naam="lokaal" kleur="currentColor" size={17} />
                </button>
              )}
              <span className="pn-num">{geladen ? toetsenVandaag.length : '–'}</span>
            </div>
            <div className="pn-rows pn-scroll">
              {toetsenVandaag.map(t => toetsRegel(t, false))}
              {toetsenLater.length > 0 && <div className="pn-lbl">Komende 7 dagen</div>}
              {toetsenLater.map(t => toetsRegel(t, true))}
              {geladen && toetsen.length === 0 && <p className="pn-empty">Er staan de komende week geen toetsen gepland.</p>}
            </div>
          </article>

          <article className="pn-tile t-aanw" aria-label="Aanwezigheid">
            <div className="pn-th">
              <span className="pn-ic"><Icoon naam="leerlingen" kleur="currentColor" size={18} /></span>
              <div className="pn-grow">
                <h2>{persoonlijk ? 'Mijn dag' : 'Aanwezigheid'}</h2>
                <p>
                  {persoonlijk ? 'Je lesuren van vandaag'
                    : nuUur ? `Uur ${nuNr}: ${nuAanwezig} aanwezig` : 'Over de hele dag'}
                  {!persoonlijk && magAanwezigheid && geladen && (nogDoorgeven > 0
                    ? <> · nog {nogDoorgeven} door te geven</>
                    : getoond.length > 0 && <> · alles doorgegeven</>)}
                </p>
              </div>
              {/* Per klas bekijken, zodat de lijst kort blijft */}
              {!persoonlijk && klassen.length + (zonderKlas ? 1 : 0) > 1 && (
                <select value={klas} onChange={e => kiesKlas(e.target.value)} className="pn-mini" aria-label="Klas kiezen">
                  <option value="">Alle klassen</option>
                  {klassen.map(k => <option key={k} value={k}>{k}</option>)}
                  {zonderKlas && <option value={GEEN_KLAS}>Zonder klas</option>}
                </select>
              )}
            </div>

            {persoonlijk ? (
              <div className="pn-dagstrook">
                {LESUREN.map(u => {
                  const kleur = perLeerling[eigenLeerling]?.[u.id]
                  return (
                    <div key={u.id} className={uurNr(u.id) === nuNr ? 'now' : ''}
                      title={`${u.label} (${u.time}): ${kleur ? COLORS[kleur]?.label : 'niets ingepland'}`}>
                      <span style={{ background: kleur ? COLORS[kleur]?.border : undefined }} />
                      <small>{u.id.slice(1)}</small>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="pn-att">
                <table>
                  <thead>
                    <tr>
                      <th />
                      {LESUREN.map(u => (
                        <th key={u.id} className={nuUur?.id === u.id ? 'now' : ''} title={`${u.label} (${u.time})`}>{u.id.slice(1)}</th>
                      ))}
                      <th title="Is de leerling geweest? Door de coach door te geven."><Icoon naam="vink" kleur="currentColor" size={12} /></th>
                    </tr>
                  </thead>
                  <tbody>
                    {getoond.map(s => {
                      const status = geweest[s.id]
                      const tekst = status === true ? 'geweest' : status === false ? 'niet geweest' : 'nog niet doorgegeven'
                      return (
                        <tr key={s.id}>
                          <td className="n">
                            <button type="button" onClick={() => naarPlanner(s.id)}
                              title={klasTekst(s) ? `${s.name} · ${klasTekst(s)}` : s.name}>{s.name}</button>
                          </td>
                          {LESUREN.map(u => {
                            const kleur = perLeerling[s.id]?.[u.id]
                            return (
                              <td key={u.id} className={nuUur?.id === u.id ? 'now' : ''}
                                title={`${s.name} · ${u.label}: ${kleur ? COLORS[kleur]?.label : 'niets ingepland'}`}>
                                <span className="pn-d" style={kleur ? { background: COLORS[kleur]?.border } : undefined} />
                              </td>
                            )
                          })}
                          {/* Door de coach door te geven: is de leerling vandaag geweest? */}
                          <td>
                            <button type="button" disabled={!magAanwezigheid} onClick={() => wisselGeweest(s.id)}
                              title={`${s.name}: ${tekst}`} aria-label={`${s.name}: ${tekst}`}
                              className={`pn-ok${status === true ? ' on' : status === false ? ' nee' : ''}`}>
                              {status === true && <Icoon naam="vink" kleur="#fff" size={11} />}
                              {status === false && <Icoon naam="sluit" kleur="#fff" size={11} />}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {geladen && leerlingen.length === 0 && <p className="pn-empty">Er zijn nog geen leerlingen.</p>}
              </div>
            )}
            <div className="pn-legend">
              {COLOR_ORDER.filter(k => persoonlijk ? Object.values(perLeerling[eigenLeerling] ?? {}).includes(k) : true).map(k => (
                <span key={k}><i className="pn-d" style={{ background: COLORS[k].border }} />{COLORS[k].label}</span>
              ))}
            </div>
          </article>

          <article className="pn-tile t-doc" aria-label="Aanwezigheid docenten">
            <div className="pn-th">
              <span className="pn-ic"><Icoon naam="klok" kleur="currentColor" size={18} /></span>
              <div className="pn-grow">
                <h2>Docenten</h2>
                <p>{persoonlijk ? 'Lessen aan jouw klas per lesuur' : 'Wie geeft wanneer les (Zermelo)'}</p>
              </div>
            </div>
            {weekdag > 4 ? (
              <p className="pn-empty">Vandaag is geen lesdag.</p>
            ) : (
              <>
                <div>
                  {LESUREN.map(u => (
                    <div key={u.id} className={`pn-lu${nuUur?.id === u.id ? ' now' : ''}`}>
                      <b>{u.id.slice(1)}</b>
                      <span className="tm">{u.time}</span>
                      <span className="cs">
                        {(docentenPerUur[u.id] ?? []).map((d, i) => <DocentVak key={`${d.docent}|${i}`} d={d} persoonlijk={persoonlijk} />)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pn-legend">
                  <span>Wijs een blokje aan voor docent, vak, klas en lokaal.</span>
                </div>
                {docenten.length === 0 && (
                  <p className="pn-empty">{persoonlijk
                    ? 'Er staan vandaag geen lessen aan jouw klas in Zermelo.'
                    : 'Er staan vandaag geen lessen in Zermelo voor de gekozen docenten. De beheerder kiest de docenten bij Instellingen → Zermelo.'}</p>
                )}
              </>
            )}
          </article>

          {/* Ziekmeldingen (uit de weekplanning-app) */}
          {!persoonlijk && (
            <ZiekTegel leerlingen={leerlingen} breed={!magVerlof} navigate={navigate} ververs={ververs}
              onGewijzigd={() => setVervers(n => n + 1)} />
          )}

          {magVerlof && (
            <article className="pn-tile t-verlof" aria-label="Verlof en toetsen">
              <div className="pn-th">
                <span className="pn-ic"><Icoon naam="hand" kleur="currentColor" size={18} /></span>
                <div className="pn-grow">
                  <h2>Verlof</h2>
                  <p>Aanvragen en toetsen herplannen</p>
                </div>
                {verlof.length > 0 && <span className="pn-num">{verlof.length}</span>}
                {/* Verlof invoeren voor een leerling (meteen goedgekeurd) */}
                <button type="button" className="pn-plus" onClick={() => setVerlofVoor('kies')}
                  title="Verlof invoeren voor een leerling" aria-label="Verlof invoeren voor een leerling">
                  <Icoon naam="hand" kleur="currentColor" size={15} />
                </button>
                {/* Planning van een club, team of losse leerlingen in één keer wijzigen */}
                {magGroep && (
                  <button type="button" className="pn-plus" onClick={() => setToonGroep(true)}
                    title="Planning wijzigen voor een club, team of meerdere leerlingen" aria-label="Planning wijzigen">
                    <Plus size={15} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="pn-rows pn-scroll">
                {verlof.map(a => {
                  const herplannen = a.status === 'goedgekeurd'
                  return (
                    <button key={a.id} type="button" className="pn-r" onClick={toonVerlofVenster}>
                      <span className="pn-nm">
                        {a.students?.name ?? 'Leerling'}
                        <small>{periodeTekst(a)} · {redenLabel(a.reden)}</small>
                      </span>
                      <span className={`pn-chip ${herplannen ? 'c-am' : 'c-or'}`}>{herplannen ? 'Toets herplannen' : 'Verlof beoordelen'}</span>
                    </button>
                  )
                })}
                {verlof.length === 0 && <p className="pn-empty">Er staat niets open.</p>}
              </div>
            </article>
          )}
        </section>

      </div>

      {verlofVoor === 'kies' && (
        <KiesLeerling leerlingen={leerlingen} titel="Verlof invoeren voor…"
          onKies={s => setVerlofVoor(s)} onClose={() => setVerlofVoor(null)} />
      )}
      {verlofVoor && verlofVoor !== 'kies' && (
        <VerlofAanvraagModal leerling={verlofVoor} schoolId={effectiveSchoolId} namens
          onClose={() => { setVerlofVoor(null); setVervers(n => n + 1) }} />
      )}

      {toonToetslokaal && (
        <Toetslokaal schoolId={effectiveSchoolId}
          onClose={() => setToonToetslokaal(false)} onGewijzigd={() => setVervers(n => n + 1)} />
      )}
      {toonGroep && (
        <GroepsWijziging schoolId={effectiveSchoolId}
          onClose={() => setToonGroep(false)} onKlaar={() => setVervers(n => n + 1)} />
      )}
    </div>
  )
}

// "Parmant Joris" → "PJ"
function initialen(naam) {
  return naam.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
}

// ISO-weeknummer
function weekNr(datum) {
  const d = new Date(Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()))
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d - jan1) / 86400000 + 1) / 7)
}

// Eén Zermelo-les in een lesuur. Medewerkers zien de afkorting van de docent,
// een leerling het vak. Bij aanwijzen (of focus): docent, vak, klas en lokaal.
// Een vervallen les is doorgestreept.
function DocentVak({ d, persoonlijk }) {
  const [open, setOpen] = useState(false)
  const label = persoonlijk
    ? (d.vak || String(d.docent ?? '').slice(0, 3)).toUpperCase()
    : String(d.code || d.docent || '').toUpperCase()
  return (
    <span className="pn-vakplek" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <span tabIndex={0} className="pn-dc les" style={d.vervallen ? { textDecoration: 'line-through', opacity: 0.55 } : undefined}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>{label}</span>
      {open && (
        <span className="pn-tip" role="tooltip">
          <strong>{d.docent}</strong>
          <span>{d.vak ? `${d.vak}` : 'Les'}{d.klassen ? ` aan ${d.klassen}` : ''}{d.vervallen ? ' · vervallen' : ''}</span>
          <span>{d.lokaal ? `Lokaal ${d.lokaal}` : 'Geen lokaal bekend'}</span>
        </span>
      )}
    </span>
  )
}

// Een leerling kiezen (voor Verlof invoeren): zoeken op naam of klas
function KiesLeerling({ leerlingen, titel, onKies, onClose }) {
  const [zoek, setZoek] = useState('')
  const q = zoek.trim().toLowerCase()
  const lijst = [...leerlingen]
    .filter(s => !q || (s.name ?? '').toLowerCase().includes(q) || (s.klass ?? '').toLowerCase().includes(q))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'nl'))
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div style={KL.overlay} onClick={onClose}>
      <div style={KL.venster} onClick={e => e.stopPropagation()} role="dialog" aria-label={titel}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>{titel}</h2>
          <button type="button" style={KL.sluit} onClick={onClose} aria-label="Sluiten"><Icoon naam="sluit" /></button>
        </div>
        <input style={KL.input} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek op naam of klas…" autoFocus aria-label="Leerling zoeken" />
        <div style={KL.lijst}>
          {lijst.map(s => (
            <button key={s.id} type="button" style={KL.item} onClick={() => onKies(s)}>
              <span style={{ fontWeight: 600 }}>{s.name}</span>
              {klasTekst(s) && <span style={{ color: '#77756F', fontSize: 12.5 }}>{klasTekst(s)}</span>}
            </button>
          ))}
          {lijst.length === 0 && <p style={{ margin: 0, padding: 12, color: '#77756F', fontSize: 13.5 }}>Geen leerlingen gevonden.</p>}
        </div>
      </div>
    </div>
  )
}

const KL = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(30,31,34,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '48px 16px', zIndex: 200 },
  venster: { background: '#fff', borderRadius: 14, boxShadow: '0 10px 40px rgba(0,0,0,0.18)', width: 'min(420px, 100%)', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box' },
  sluit: { border: 0, background: 'none', cursor: 'pointer', color: '#77756F', padding: 4 },
  input: { padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box', width: '100%' },
  lijst: { maxHeight: 360, overflowY: 'auto', border: '1px solid #EDEBE7', borderRadius: 10 },
  item: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid #F0EEE9', background: '#fff', padding: '9px 12px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14 },
}
