import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { toegangTekst } from '../lib/toegang'
import { klasTekst } from '../lib/leerling'
import { RECHTEN, OUDER_RECHTEN } from '../lib/rechten'
import Icoon from './Icoon'
import ToegangModal from './ToegangModal'

async function functieFout(data, error, fallback) {
  let melding = data?.error
  if (!melding && error?.context?.json) {
    try { melding = (await error.context.json()).error } catch {}
  }
  return melding || error?.message || fallback
}

const LEEG_FORM = { voornaam: '', achternaam: '', email: '', vak: '', kind: '' }

/**
 * Instellingen → Rollen (alleen de Plan-it-beheerder en de superadmin).
 *
 * Per functie (Coördinator, Coach, Docent, Teamleider, Directeur, eigen
 * functies en Ouder) de mensen met die functie, een knop om iemand uit te
 * nodigen en de rechten: wat de functie mag zien en gebruiken. Een vinkje uit
 * betekent ook in de database dicht. De beheerder heeft altijd alle rechten.
 */
export default function RollenBeheer() {
  const { effectiveSchoolId: schoolId, user } = useAuth()

  const [functies, setFuncties]   = useState([])
  const [leden, setLeden]         = useState([])
  const [toegang, setToegang]     = useState({})       // user_id → rijen
  const [leerlingen, setLeerlingen] = useState([])
  const [open, setOpen]           = useState(null)     // functie-id waarvan de rechten open staan
  const [toevoegenAan, setToevoegenAan] = useState(null) // functie-id waarvoor iemand wordt uitgenodigd
  const [form, setForm]           = useState(LEEG_FORM)
  const [bezig, setBezig]         = useState(false)
  const [rechtBezig, setRechtBezig] = useState(null)
  const [melding, setMelding]     = useState(null)     // { goed, tekst }
  const [toegangVoor, setToegangVoor] = useState(null)
  const [nieuweFunctie, setNieuweFunctie] = useState(null) // { naam, kopie }
  const [hernoem, setHernoem]     = useState(null)     // { id, naam }

  async function laad() {
    const [{ data: f }, { data: l, error }, { data: t }, { data: s }] = await Promise.all([
      supabase.from('functies').select('id, sleutel, naam, basis_rol, rechten, volgorde')
        .eq('school_id', schoolId).order('volgorde').order('naam'),
      supabase.rpc('beheer_functie_leden', { p_school: schoolId }),
      supabase.from('begeleider_toegang').select('user_id, klass, student_id').eq('school_id', schoolId),
      supabase.from('students').select('id, name, onderwijssoort, klass, year')
        .eq('school_id', schoolId).order('name'),
    ])
    if (error) setMelding({ goed: false, tekst: error.message })
    setFuncties(f ?? [])
    setLeden(l ?? [])
    const per = {}
    ;(t ?? []).forEach(r => { (per[r.user_id] ??= []).push(r) })
    setToegang(per)
    setLeerlingen(s ?? [])
  }
  useEffect(() => { if (schoolId) laad() }, [schoolId])

  const medewerkerFuncties = functies.filter(f => f.basis_rol !== 'ouder')
  const beheerders = leden.filter(l => l.role === 'admin')
  const ouderFunctie = functies.find(f => f.basis_rol === 'ouder')
  const ledenVan = (f) => leden.filter(l => l.functie_id === f.id)
  const rechtenGroepen = useMemo(() => {
    const g = {}
    RECHTEN.forEach(r => { (g[r.groep] ??= []).push(r) })
    return Object.entries(g)
  }, [])

  // ── rechten ───────────────────────────────────────────────────────────────
  async function wisselRecht(f, recht) {
    const aan = f.rechten.includes(recht)
    const nieuw = aan ? f.rechten.filter(r => r !== recht) : [...f.rechten, recht]
    setRechtBezig(`${f.id}|${recht}`)
    setFuncties(lijst => lijst.map(x => x.id === f.id ? { ...x, rechten: nieuw } : x))
    const { error } = await supabase.from('functies').update({ rechten: nieuw }).eq('id', f.id)
    setRechtBezig(null)
    if (error) {
      setFuncties(lijst => lijst.map(x => x.id === f.id ? { ...x, rechten: f.rechten } : x))
      setMelding({ goed: false, tekst: 'Het recht kon niet worden opgeslagen.' })
    }
  }

  // ── eigen functies ────────────────────────────────────────────────────────
  async function maakFunctie() {
    const naam = nieuweFunctie.naam.trim()
    if (!naam) return
    if (functies.some(f => f.naam.toLowerCase() === naam.toLowerCase())) {
      setMelding({ goed: false, tekst: `Er bestaat al een functie "${naam}".` }); return
    }
    const bron = functies.find(f => f.id === nieuweFunctie.kopie)
    setBezig(true)
    const { data, error } = await supabase.from('functies').insert({
      school_id: schoolId, naam, basis_rol: 'coach', rechten: bron?.rechten ?? ['planner_bekijken'],
      volgorde: Math.max(60, ...functies.filter(f => f.basis_rol !== 'ouder').map(f => f.volgorde + 1)),
    }).select('id').single()
    setBezig(false)
    if (error) { setMelding({ goed: false, tekst: 'De functie kon niet worden toegevoegd.' }); return }
    setNieuweFunctie(null)
    await laad()
    setOpen(data.id)
  }

  async function bewaarNaam() {
    const naam = hernoem.naam.trim()
    if (!naam) return
    const { error } = await supabase.from('functies').update({ naam }).eq('id', hernoem.id)
    if (error) { setMelding({ goed: false, tekst: 'De naam kon niet worden opgeslagen (bestaat die al?).' }); return }
    setHernoem(null)
    laad()
  }

  async function verwijderFunctie(f) {
    if (!window.confirm(`De functie "${f.naam}" verwijderen?`)) return
    const { error } = await supabase.from('functies').delete().eq('id', f.id)
    if (error) { setMelding({ goed: false, tekst: 'De functie kon niet worden verwijderd.' }); return }
    laad()
  }

  // ── mensen ────────────────────────────────────────────────────────────────
  async function nodigUit(f) {
    const isOuder = f.basis_rol === 'ouder'
    if (!form.email.trim()) { setMelding({ goed: false, tekst: 'Vul een e-mailadres in.' }); return }
    if (isOuder && !form.kind) { setMelding({ goed: false, tekst: 'Kies het kind van deze ouder.' }); return }
    setBezig(true); setMelding(null)
    const naam = `${form.voornaam.trim()} ${form.achternaam.trim()}`.trim()
    const { data, error } = await supabase.functions.invoke('beheer-rollen', {
      body: {
        action: 'invite', organizationId: schoolId, product: 'plan_it',
        role: f.basis_rol, functieId: f.basis_rol === 'admin' ? undefined : f.id,
        email: form.email.trim(), naam: naam || undefined,
        subject: form.vak.trim() || undefined,
        studentId: isOuder ? form.kind : undefined,
      },
    })
    setBezig(false)
    if (error || data?.error) {
      setMelding({ goed: false, tekst: await functieFout(data, error, 'Toevoegen is mislukt.') }); return
    }
    const adres = form.email.trim()
    setMelding({ goed: true, tekst: `${adres} is nu ${f.naam.toLowerCase()} en kan inloggen met het Microsoft-schoolaccount.` })
    setForm(LEEG_FORM); setToevoegenAan(null)
    laad()
  }

  async function verwijder(l) {
    if (!window.confirm(`${l.naam || l.email} verwijderen uit Plan-it?`)) return
    const { data, error } = await supabase.functions.invoke('beheer-rollen', { body: { action: 'remove', userRoleId: l.id } })
    if (error || data?.error) { setMelding({ goed: false, tekst: await functieFout(data, error, 'Verwijderen is mislukt.') }); return }
    laad()
  }

  // ── weergave ──────────────────────────────────────────────────────────────
  const rechtenPaneel = (f) => {
    const keuzes = f.basis_rol === 'ouder' ? RECHTEN.filter(r => OUDER_RECHTEN.includes(r.key)) : null
    const groepen = keuzes ? [['Wat ziet een ouder van het eigen kind?', keuzes]] : rechtenGroepen
    return (
      <div style={S.paneel}>
        {groepen.map(([groep, lijst]) => (
          <div key={groep} style={S.rechtGroep}>
            <div style={S.groepKop}>{groep}</div>
            {lijst.map(r => {
              const aan = f.rechten.includes(r.key)
              return (
                <label key={r.key} style={S.recht}>
                  <input type="checkbox" checked={aan} disabled={rechtBezig === `${f.id}|${r.key}`}
                    onChange={() => wisselRecht(f, r.key)} style={{ accentColor: '#2D82B5', width: 16, height: 16 }} />
                  <span>{r.label}</span>
                </label>
              )
            })}
          </div>
        ))}
        <p style={S.klein}>Wijzigingen gelden direct, ook voor wie al is ingelogd (na verversen van de pagina).</p>
      </div>
    )
  }

  const lidRegel = (l, f) => {
    const isOuder = f.basis_rol === 'ouder'
    const tekst = isOuder ? null : toegangTekst(toegang[l.user_id] ?? [])
    return (
      <div key={l.id} style={S.lid}>
        <div style={{ minWidth: 0 }}>
          <span style={{ fontWeight: 600, fontSize: 14 }}>{l.naam || l.email || '–'}</span>
          {l.email && l.naam && <span style={S.mail}>{l.email}</span>}
          {isOuder && l.student_naam && <span style={S.kindLabel}>ouder van {l.student_naam}</span>}
          <span style={{ ...S.status, ...(l.actief ? S.statusActief : S.statusUit) }}
            title={l.actief ? 'Heeft al eens ingelogd' : 'Heeft nog niet ingelogd'}>
            {l.actief ? 'actief' : 'nog niet ingelogd'}
          </span>
          {!isOuder && l.user_id && (
            <button type="button" onClick={() => setToegangVoor({ ...l, functieNaam: f.naam, rechten: f.rechten })}
              title="Klassen en leerlingen koppelen"
              style={{ ...S.toegang, ...(f.rechten.includes('alle_leerlingen') ? S.toegangAlle : tekst ? S.toegangAan : S.toegangUit) }}>
              {f.rechten.includes('alle_leerlingen') ? 'ziet alle leerlingen' : (tekst ?? 'ziet nog geen leerlingen')}
            </button>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {!isOuder && l.user_id && !f.rechten.includes('alle_leerlingen') && (
            <button type="button" style={S.icoonBtn} onClick={() => setToegangVoor({ ...l, functieNaam: f.naam, rechten: f.rechten })}
              title="Klassen en leerlingen koppelen"><Icoon naam="leerlingen" /></button>
          )}
          <button type="button" style={S.icoonBtn} onClick={() => verwijder(l)} title="Verwijderen uit de weekplanning"><Icoon naam="prullenbak" /></button>
        </div>
      </div>
    )
  }

  const toevoegForm = (f) => {
    const isOuder = f.basis_rol === 'ouder'
    return (
      <div style={S.form}>
        <div style={S.formRij}>
          <input style={S.input} placeholder="Voornaam" value={form.voornaam} onChange={e => setForm(x => ({ ...x, voornaam: e.target.value }))} />
          <input style={S.input} placeholder="Achternaam" value={form.achternaam} onChange={e => setForm(x => ({ ...x, achternaam: e.target.value }))} />
        </div>
        <input style={S.inputLos} type="email" placeholder="E-mailadres *" value={form.email} onChange={e => setForm(x => ({ ...x, email: e.target.value }))} />
        {isOuder && (
          <select style={S.inputLos} value={form.kind} onChange={e => setForm(x => ({ ...x, kind: e.target.value }))} aria-label="Kind">
            <option value="">Kies het kind *</option>
            {leerlingen.map(s => <option key={s.id} value={s.id}>{s.name}{klasTekst(s) ? ` · ${klasTekst(s)}` : ''}</option>)}
          </select>
        )}
        {!isOuder && f.rechten.includes('beschikbaarheid') && (
          <input style={S.inputLos} placeholder="Vak (optioneel)" value={form.vak} onChange={e => setForm(x => ({ ...x, vak: e.target.value }))} />
        )}
        <div style={S.formKnoppen}>
          <button type="button" style={S.annuleer} onClick={() => { setToevoegenAan(null); setForm(LEEG_FORM) }} disabled={bezig}>Annuleren</button>
          <button type="button" style={S.bewaar} onClick={() => nodigUit(f)} disabled={bezig}>{bezig ? 'Toevoegen…' : 'Toevoegen'}</button>
        </div>
      </div>
    )
  }

  // ── Beheerders: alle rechten, ook rollen en andere beheerders ──────────────
  const BEHEER = { id: '__beheerders__', basis_rol: 'admin', naam: 'Beheerder', rechten: [] }
  const beheerdersKaart = () => (
    <section style={{ ...S.kaart, ...S.kaartBeheer }}>
      <div style={S.kaartKop}>
        <div style={S.titel}>Beheerders<span style={S.aantal}>{beheerders.length}</span></div>
        <span style={S.klein}>Altijd alle rechten</span>
      </div>
      <p style={{ ...S.leeg, marginTop: 0 }}>
        Een beheerder kan alles in de app, ook rollen en rechten instellen en andere beheerders toevoegen of verwijderen.
        Heeft iemand al een functie (bijvoorbeeld coach), dan wordt die vervangen door beheerder.
      </p>
      {beheerders.map(l => {
        const zelf = l.user_id === user?.id
        return (
          <div key={l.id} style={S.lid}>
            <div style={{ minWidth: 0 }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{l.naam || l.email || '–'}</span>
              {l.email && l.naam && <span style={S.mail}>{l.email}</span>}
              {zelf && <span style={{ ...S.status, ...S.statusActief }}>jij</span>}
              {!zelf && (
                <span style={{ ...S.status, ...(l.actief ? S.statusActief : S.statusUit) }}
                  title={l.actief ? 'Heeft al eens ingelogd' : 'Heeft nog niet ingelogd'}>
                  {l.actief ? 'actief' : 'nog niet ingelogd'}
                </span>
              )}
            </div>
            {!zelf && (
              <button type="button" style={S.icoonBtn} onClick={() => verwijder(l)}
                title="Beheerdersrol intrekken (deze persoon heeft daarna geen toegang meer)"><Icoon naam="prullenbak" /></button>
            )}
          </div>
        )
      })}
      {toevoegenAan === BEHEER.id ? toevoegForm(BEHEER) : (
        <button type="button" style={S.toevoegen} onClick={() => { setToevoegenAan(BEHEER.id); setForm(LEEG_FORM); setMelding(null) }}>
          + Beheerder toevoegen
        </button>
      )}
    </section>
  )

  const functieKaart = (f) => {
    const lijst = ledenVan(f)
    const eigen = !f.sleutel
    const isOuder = f.basis_rol === 'ouder'
    return (
      <section key={f.id} style={S.kaart}>
        <div style={S.kaartKop}>
          {hernoem?.id === f.id ? (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input style={{ ...S.input, width: 200 }} value={hernoem.naam} maxLength={60} autoFocus
                onChange={e => setHernoem(h => ({ ...h, naam: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') bewaarNaam(); if (e.key === 'Escape') setHernoem(null) }} />
              <button type="button" style={S.bewaar} onClick={bewaarNaam}>Opslaan</button>
              <button type="button" style={S.annuleer} onClick={() => setHernoem(null)}>Annuleren</button>
            </div>
          ) : (
            <div style={S.titel}>
              {isOuder ? 'Ouders' : f.naam}
              <span style={S.aantal}>{lijst.length}</span>
              {eigen && <span style={S.eigenLabel}>eigen functie</span>}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button type="button" style={{ ...S.rechtenKnop, ...(open === f.id ? S.rechtenKnopAan : {}) }}
              onClick={() => setOpen(o => o === f.id ? null : f.id)} aria-expanded={open === f.id}>
              Rechten ({isOuder ? f.rechten.filter(r => OUDER_RECHTEN.includes(r)).length : f.rechten.length})
            </button>
            {!isOuder && (
              <button type="button" style={S.icoonBtn} onClick={() => setHernoem({ id: f.id, naam: f.naam })}
                title="Naam wijzigen"><Icoon naam="potlood" /></button>
            )}
            {eigen && (
              <button type="button" style={{ ...S.icoonBtn, ...(lijst.length ? { opacity: 0.3, cursor: 'not-allowed' } : {}) }}
                disabled={lijst.length > 0} onClick={() => verwijderFunctie(f)}
                title={lijst.length ? 'Verwijder eerst de mensen met deze functie' : 'Functie verwijderen'}><Icoon naam="prullenbak" /></button>
            )}
          </div>
        </div>

        {open === f.id && rechtenPaneel(f)}

        {lijst.length === 0 && <p style={S.leeg}>Nog niemand met deze functie.</p>}
        {lijst.map(l => lidRegel(l, f))}

        {toevoegenAan === f.id ? toevoegForm(f) : (
          <button type="button" style={S.toevoegen} onClick={() => { setToevoegenAan(f.id); setForm(LEEG_FORM); setMelding(null) }}>
            + {isOuder ? 'Ouder' : f.naam} toevoegen
          </button>
        )}
      </section>
    )
  }

  return (
    <div>
      <p style={S.intro}>
        Nodig mensen uit met een functie en bepaal per functie wat die mag zien en gebruiken. Een recht dat uit staat, is
        ook echt dicht. De beheerder heeft altijd alle rechten.
      </p>

      {melding && (
        <div style={{ ...S.melding, ...(melding.goed ? S.meldingGoed : S.meldingFout) }}>
          <span>{melding.tekst}</span>
          <button type="button" onClick={() => setMelding(null)} aria-label="Melding sluiten" style={S.meldingSluit}>×</button>
        </div>
      )}

      {beheerdersKaart()}

      {medewerkerFuncties.map(functieKaart)}

      {/* Eigen functie toevoegen */}
      {nieuweFunctie ? (
        <section style={{ ...S.kaart, ...S.kaartNieuw }}>
          <div style={S.titel}>Nieuwe functie</div>
          <div style={S.formRij}>
            <input style={S.input} placeholder="Naam van de functie, bijv. Mentor" value={nieuweFunctie.naam} maxLength={60} autoFocus
              onChange={e => setNieuweFunctie(n => ({ ...n, naam: e.target.value }))} />
            <select style={S.input} value={nieuweFunctie.kopie} onChange={e => setNieuweFunctie(n => ({ ...n, kopie: e.target.value }))}
              aria-label="Rechten overnemen van">
              <option value="">Begin met alleen "Weekplanner bekijken"</option>
              {medewerkerFuncties.map(f => <option key={f.id} value={f.id}>Rechten overnemen van {f.naam}</option>)}
            </select>
          </div>
          <div style={S.formKnoppen}>
            <button type="button" style={S.annuleer} onClick={() => setNieuweFunctie(null)} disabled={bezig}>Annuleren</button>
            <button type="button" style={S.bewaar} onClick={maakFunctie} disabled={bezig || !nieuweFunctie.naam.trim()}>Functie toevoegen</button>
          </div>
        </section>
      ) : (
        <button type="button" style={S.nieuweFunctieKnop} onClick={() => setNieuweFunctie({ naam: '', kopie: '' })}>
          + Eigen functie toevoegen
        </button>
      )}

      {ouderFunctie && functieKaart(ouderFunctie)}

      {toegangVoor && (
        <ToegangModal schoolId={schoolId} persoon={toegangVoor}
          onClose={(gewijzigd) => { setToegangVoor(null); if (gewijzigd) laad() }} />
      )}
    </div>
  )
}

const S = {
  intro: { margin: '0 0 16px', fontSize: 13.5, color: '#666', lineHeight: 1.5 },
  melding: {
    margin: '0 0 14px', padding: '10px 14px', borderRadius: 10, fontSize: 13.5, lineHeight: 1.45,
    display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', border: '1px solid',
  },
  meldingGoed: { background: '#ECFDF5', color: '#065F46', borderColor: '#A7F3D0' },
  meldingFout: { background: '#FEF2F2', color: '#991B1B', borderColor: '#FECACA' },
  meldingSluit: { background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 },
  kaart: { background: '#fff', borderRadius: 16, border: '1px solid #F3D2A6', padding: '16px 20px', marginBottom: 16 },
  kaartNieuw: { borderStyle: 'dashed', display: 'flex', flexDirection: 'column', gap: 10 },
  kaartKop: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 },
  titel: { fontSize: 15, fontWeight: 700, color: '#1E1F22', display: 'flex', alignItems: 'center', gap: 8 },
  aantal: { fontSize: 11, fontWeight: 800, color: '#2D82B5', background: '#E5EFF6', border: '1px solid #D6E6F1', borderRadius: 100, padding: '1px 8px' },
  eigenLabel: { fontSize: 11, fontWeight: 600, color: '#5B21B6', background: '#EDE9FE', borderRadius: 4, padding: '1px 6px' },
  rechtenKnop: {
    padding: '5px 12px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 12.5, fontWeight: 700, color: '#555', cursor: 'pointer', fontFamily: 'inherit',
  },
  rechtenKnopAan: { borderColor: '#2D82B5', background: '#E5EFF6', color: '#2D82B5' },
  paneel: { background: '#F7F6F3', border: '1px solid #EDEBE7', borderRadius: 10, padding: '12px 14px', margin: '4px 0 12px' },
  rechtGroep: { marginBottom: 10 },
  groepKop: { fontSize: 11, fontWeight: 800, color: '#A8A59F', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 },
  recht: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, color: '#1E1F22', padding: '4px 0', cursor: 'pointer' },
  klein: { fontSize: 12, color: '#A8A59F', margin: 0 },
  leeg: { margin: '4px 0 10px', color: '#A8A59F', fontSize: 14 },
  lid: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 0', borderBottom: '1px solid #EDEBE7' },
  mail: { color: '#77756F', fontSize: 13, marginLeft: 8 },
  kindLabel: { marginLeft: 8, fontSize: 11, fontWeight: 600, color: '#3B6FB0', background: '#EAF1FA', borderRadius: 4, padding: '1px 6px' },
  status: { marginLeft: 8, fontSize: 11, fontWeight: 600, borderRadius: 4, padding: '1px 6px' },
  statusActief: { color: '#065F46', background: '#D1FAE5' },
  statusUit: { color: '#92400e', background: '#fef3c7' },
  toegang: { marginLeft: 8, fontSize: 11, fontWeight: 700, borderRadius: 4, padding: '1px 7px', cursor: 'pointer', fontFamily: 'inherit', border: '1px solid' },
  toegangAan: { color: '#2D82B5', background: '#E5EFF6', borderColor: '#D6E6F1' },
  toegangUit: { color: '#B42318', background: '#FEE4E2', borderColor: '#FDA29B' },
  toegangAlle: { color: '#065F46', background: '#ECFDF5', borderColor: '#A7F3D0', cursor: 'default' },
  icoonBtn: { background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, padding: '2px 4px' },
  toevoegen: {
    marginTop: 10, padding: '7px 14px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#EDEBE7',
    fontSize: 13.5, fontWeight: 600, color: '#333', cursor: 'pointer', fontFamily: 'inherit',
  },
  nieuweFunctieKnop: {
    margin: '0 0 16px', padding: '9px 16px', borderRadius: 10, border: '1.5px dashed #2D82B5', background: '#F4F8FB',
    fontSize: 14, fontWeight: 700, color: '#2D82B5', cursor: 'pointer', fontFamily: 'inherit', width: '100%',
  },
  form: { marginTop: 10, background: '#F7F6F3', borderRadius: 10, border: '1.5px solid #E7E4DE', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 },
  formRij: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  input: {
    flex: '1 1 160px', padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', background: '#fff', boxSizing: 'border-box', minWidth: 0,
  },
  // Een veld dat los in de kolom staat: geen flex-basis, anders wordt het 160px hoog
  inputLos: {
    flex: 'none', padding: '8px 12px', border: '1.5px solid #E7E4DE', borderRadius: 8, fontSize: 14,
    fontFamily: 'inherit', background: '#fff', boxSizing: 'border-box', width: '100%',
  },
  kaartBeheer: { borderColor: '#C7DCEB', background: '#FAFCFE' },
  formKnoppen: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  annuleer: {
    padding: '7px 14px', borderRadius: 8, border: '1.5px solid #E7E4DE', background: '#fff',
    fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
  bewaar: {
    padding: '7px 16px', borderRadius: 8, border: 'none', background: '#2D82B5', color: '#fff',
    fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  },
}
