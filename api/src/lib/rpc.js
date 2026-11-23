// Serverfuncties (POST /api/rpc/{naam}) — de vertaling van de Postgres-
// functies uit Plan-it (security definer). Elke functie controleert zelf wie
// het mag; de argumenten hebben dezelfde namen als in Plan-it (p_...).
import { params, selectRows, fromDb, badRequest, forbidden, nowIso } from './db.js'
import { RECHTEN, checkLeerlingen } from './auth.js'
import { schrijfPlanning } from './data.js'
import { zermeloVoorLeerling } from './zermelo.js'

const STAF = ['coordinator', 'coach', 'docent']

// ── Hulpjes ───────────────────────────────────────────────────────────────

async function all(ctx, table, sql, P) {
  return selectRows(ctx.db, table, sql, P)
}
async function raw(ctx, sql, P) {
  return (await ctx.db.query(sql, P?.values ?? {})).rows
}
const eigenSchool = (ctx, school) => {
  if (!ctx.school || (school && String(school).toLowerCase() !== ctx.school)) throw forbidden('Geen toegang tot deze school')
}
const naamVan = (u) => (u?.naam && u.naam.trim()) || (u?.email ? u.email.split('@')[0] : '')

// Rechten van alle medewerkers van de school: Map user_id → { role, rechten, functieNaam }
async function rechtenKaart(ctx) {
  const q = ctx.db.q, P = params()
  const rollen = await all(ctx, 'user_roles', `SELECT * FROM ${q('user_roles')} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P)
  const P2 = params()
  const functies = await all(ctx, 'functies', `SELECT * FROM ${q('functies')} WHERE ${q('school_id')} = ${P2.add(ctx.school)}`, P2)
  const perId = new Map(functies.map(f => [f.id, f]))
  const perSleutel = new Map(functies.map(f => [f.sleutel, f]))
  const kaart = new Map()
  for (const r of rollen) {
    const f = r.functie_id ? perId.get(r.functie_id) : perSleutel.get(r.role)
    kaart.set(r.user_id, {
      rol: r,
      role: r.role,
      rechten: r.role === 'admin' ? RECHTEN : ([...STAF, 'ouder'].includes(r.role) ? (f?.rechten ?? []) : []),
      functieNaam: f?.naam ?? null,
      functieId: f?.id ?? null,
    })
  }
  return kaart
}

async function usersVanSchool(ctx) {
  const q = ctx.db.q, P = params()
  const rows = await all(ctx, 'users', `SELECT * FROM ${q('users')} WHERE ${q('id')} IN (SELECT ${q('user_id')} FROM ${q('user_roles')} WHERE ${q('school_id')} = ${P.add(ctx.school)})`, P)
  return new Map(rows.map(u => [u.id, u]))
}

async function student(ctx, id) {
  const q = ctx.db.q, P = params()
  const [s] = await all(ctx, 'students', `SELECT * FROM ${q('students')} WHERE ${q('id')} = ${P.add(id)}`, P)
  return s ?? null
}

// ── Rechten en leden ──────────────────────────────────────────────────────

async function rechten_van(ctx, { p_user, p_school }) {
  eigenSchool(ctx, p_school)
  if (p_user !== ctx.user?.id && !ctx.isMedewerker) throw forbidden()
  const k = (await rechtenKaart(ctx)).get(p_user)
  return k ? k.rechten : null
}

async function beheer_leden(ctx, { p_org }) {
  eigenSchool(ctx, p_org)
  if (!(ctx.isAdmin || ctx.heeftRecht('leerlingen_beheren'))) throw badRequest('Geen rechten om leden te bekijken')
  const q = ctx.db.q, P = params()
  const rollen = await all(ctx, 'user_roles', `SELECT * FROM ${q('user_roles')} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P)
  const users = await usersVanSchool(ctx)
  const P2 = params()
  const studs = new Map((await all(ctx, 'students', `SELECT ${q('id')}, ${q('name')} FROM ${q('students')} WHERE ${q('school_id')} = ${P2.add(ctx.school)}`, P2)).map(s => [s.id, s]))
  return rollen.map(r => {
    const u = users.get(r.user_id)
    return {
      id: r.id, user_id: r.user_id, email: u?.email ?? null, naam: u?.naam ?? null,
      product: 'plan_it', role: r.role, student_id: r.student_id, student_naam: studs.get(r.student_id)?.name ?? null,
      actief: !!u?.laatst_ingelogd, created_at: r.created_at,
    }
  }).sort((a, b) => (a.role + a.email).localeCompare(b.role + b.email))
}

async function beheer_functie_leden(ctx, { p_school }) {
  eigenSchool(ctx, p_school)
  if (!(ctx.isAdmin || ctx.heeftRecht('leerlingen_beheren'))) throw badRequest('Geen rechten om leden te bekijken')
  const kaart = await rechtenKaart(ctx)
  const users = await usersVanSchool(ctx)
  const q = ctx.db.q, P = params()
  const studs = new Map((await all(ctx, 'students', `SELECT ${q('id')}, ${q('name')} FROM ${q('students')} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P)).map(s => [s.id, s]))
  const out = []
  for (const [uid, k] of kaart) {
    if (![...STAF, 'ouder'].includes(k.role)) continue
    const u = users.get(uid)
    out.push({
      id: k.rol.id, user_id: uid, email: u?.email ?? null, naam: u?.naam ?? null, role: k.role,
      functie_id: k.functieId, student_id: k.rol.student_id, student_naam: studs.get(k.rol.student_id)?.name ?? null,
      actief: !!u?.laatst_ingelogd,
    })
  }
  return out.sort((a, b) => String(a.email).localeCompare(String(b.email)))
}

async function vergader_teamleden(ctx, { p_school }) {
  eigenSchool(ctx, p_school)
  if (!ctx.heeftRecht('vergadering')) throw badRequest('Geen rechten')
  const kaart = await rechtenKaart(ctx)
  const users = await usersVanSchool(ctx)
  const out = []
  for (const [uid, k] of kaart) {
    if (!['admin', ...STAF].includes(k.role) || !k.rechten.includes('vergadering')) continue
    out.push({ user_id: uid, naam: naamVan(users.get(uid)), role: k.role === 'admin' ? 'beheerder' : (k.functieNaam ?? k.role) })
  }
  return out.sort((a, b) => a.naam.localeCompare(b.naam, 'nl'))
}

async function toets_ontvangers(ctx, { p_school }) {
  eigenSchool(ctx, p_school)
  if (!ctx.isMedewerker) throw badRequest('Geen rechten')
  const kaart = await rechtenKaart(ctx)
  const users = await usersVanSchool(ctx)
  const q = ctx.db.q, P = params()
  const vakken = new Map((await all(ctx, 'docent_vakken', `SELECT * FROM ${q('docent_vakken')} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P)).map(v => [v.user_id, v.vakken]))
  const volgorde = { docent: 1, coach: 2, coordinator: 3 }
  const out = []
  for (const [uid, k] of kaart) {
    if (!STAF.includes(k.role)) continue
    const u = users.get(uid)
    if (!u?.email) continue
    out.push({ naam: naamVan(u), email: u.email, role: k.role, vakken: vakken.get(uid) ?? null })
  }
  return out.sort((a, b) => volgorde[a.role] - volgorde[b.role] || a.naam.localeCompare(b.naam, 'nl'))
}

// ── Beschikbaarheid van docenten ──────────────────────────────────────────

async function docenten_op_dag(ctx, { p_school, p_dag }) {
  eigenSchool(ctx, p_school)
  if (!ctx.isMedewerker) throw badRequest('Geen rechten')
  const kaart = await rechtenKaart(ctx)
  const users = await usersVanSchool(ctx)
  const q = ctx.db.q, P = params()
  const rooster = await all(ctx, 'docent_rooster', `SELECT * FROM ${q('docent_rooster')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND ${q('day_of_week')} = ${P.add(Number(p_dag))}`, P)
  const P2 = params()
  const vakken = new Map((await all(ctx, 'docent_vakken', `SELECT * FROM ${q('docent_vakken')} WHERE ${q('school_id')} = ${P2.add(ctx.school)}`, P2)).map(v => [v.user_id, v.vakken ?? []]))
  return rooster
    .filter(r => kaart.get(r.user_id)?.rechten.includes('beschikbaarheid'))
    .map(r => ({ slot_id: r.slot_id, status: r.status, lokaal: r.lokaal, klassen: r.klassen, vakken: vakken.get(r.user_id) ?? [], docent: naamVan(users.get(r.user_id)) }))
    .sort((a, b) => a.slot_id.localeCompare(b.slot_id) || a.docent.localeCompare(b.docent, 'nl'))
}

async function docenten_voor_leerling(ctx, { p_student }) {
  const s = await student(ctx, p_student)
  if (!s || s.school_id !== ctx.school) return []
  const mag = (ctx.isMedewerker && await checkLeerlingen(ctx, [s.id]).then(() => true, () => false))
    || (['leerling', 'ouder'].includes(ctx.role) && ctx.studentId === s.id)
  if (!mag || !Array.isArray(s.vakken)) return []
  const kaart = await rechtenKaart(ctx)
  const users = await usersVanSchool(ctx)
  const q = ctx.db.q, P = params()
  const rooster = await all(ctx, 'docent_rooster', `SELECT * FROM ${q('docent_rooster')} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P)
  const P2 = params()
  const vakken = new Map((await all(ctx, 'docent_vakken', `SELECT * FROM ${q('docent_vakken')} WHERE ${q('school_id')} = ${P2.add(ctx.school)}`, P2)).map(v => [v.user_id, v.vakken ?? []]))
  const out = []
  for (const r of rooster) {
    if (!kaart.get(r.user_id)?.rechten.includes('beschikbaarheid')) continue
    for (const vak of vakken.get(r.user_id) ?? []) {
      if (!s.vakken.includes(vak)) continue
      out.push({ day_of_week: r.day_of_week, slot_id: r.slot_id, status: r.status, lokaal: r.lokaal, klassen: r.klassen, vak, docent: naamVan(users.get(r.user_id)) })
    }
  }
  return out.sort((a, b) => a.day_of_week - b.day_of_week || a.slot_id.localeCompare(b.slot_id) || a.vak.localeCompare(b.vak))
}

// ── Toetslokaal ───────────────────────────────────────────────────────────

async function toetslokaal_dag(ctx, { p_school, p_datum }) {
  eigenSchool(ctx, p_school)
  if (!ctx.heeftRecht('toetslokaal')) throw badRequest('Geen rechten')
  const q = ctx.db.q, P = params()
  const rows = await raw(ctx,
    `SELECT e.${q('slot_id')} AS slot_id, s.${q('id')} AS student_id, s.${q('name')} AS naam, s.${q('klass')} AS klas, e.${q('note')} AS note
     FROM ${q('schedule_entries')} e JOIN ${q('students')} s ON s.${q('id')} = e.${q('student_id')}
     WHERE s.${q('school_id')} = ${P.add(ctx.school)} AND e.${q('date')} = ${P.add(p_datum)} AND e.${q('color')} = 'yellow'
       AND e.${q('slot_id')} IN ('u1','u2','u3','u4','u5','u6','u7','u8','u9','u10')`, P)
  const nr = (s) => Number(String(s).slice(1))
  return rows.map(r => ({ ...r, student_id: String(r.student_id).toLowerCase() }))
    .sort((a, b) => nr(a.slot_id) - nr(b.slot_id) || String(a.naam).localeCompare(String(b.naam), 'nl'))
}

// ── PWS ───────────────────────────────────────────────────────────────────

async function zet_pws_status(ctx, { p_student, p_status }) {
  if (!ctx.heeftRecht('planner_bewerken')) throw badRequest('Geen rechten om de PWS-status te wijzigen')
  await checkLeerlingen(ctx, [p_student])
  const q = ctx.db.q, P = params()
  await ctx.db.query(`UPDATE ${q('students')} SET ${q('pws_status')} = ${P.add(p_status == null ? null : String(p_status).slice(0, 20))} WHERE ${q('id')} = ${P.add(p_student)}`, P.values)
  return null
}

// ── Groepswijziging ───────────────────────────────────────────────────────

function* dagen(van, tot) {
  const d = new Date(`${van}T12:00:00Z`), eind = new Date(`${tot}T12:00:00Z`)
  while (d <= eind) { yield d.toISOString().slice(0, 10); d.setUTCDate(d.getUTCDate() + 1) }
}
const isoDow = (ds) => { const g = new Date(`${ds}T12:00:00Z`).getUTCDay(); return g === 0 ? 7 : g }

async function planning_groepswijziging(ctx, a) {
  const { p_students, p_van, p_tot, p_vanaf_uur, p_tot_uur, p_kleur, p_opmerking, p_weekend } = a
  const note = String(p_opmerking ?? '').trim().slice(0, 200) || null
  if (!['green', 'red', 'blue', 'purple', 'orange', 'rose'].includes(p_kleur)) throw badRequest('Onbekende status')
  if (!p_van || !p_tot || p_tot < p_van || (new Date(p_tot) - new Date(p_van)) / 864e5 > 60) throw badRequest('Kies een periode van hoogstens 60 dagen')
  const vanaf = p_vanaf_uur ?? 1, totUur = p_tot_uur ?? 10
  if (vanaf < 1 || vanaf > 10 || totUur < 1 || totUur > 10 || (p_van === p_tot && vanaf > totUur)) throw badRequest('De lesuren kloppen niet')
  if (!Array.isArray(p_students) || !p_students.length || p_students.length > 1000) throw badRequest('Kies minstens één leerling')
  if (!ctx.heeftRecht('planner_bewerken')) throw badRequest('Je mag de planning van deze leerlingen niet wijzigen')
  await checkLeerlingen(ctx, p_students).catch(() => { throw badRequest('Je mag de planning van deze leerlingen niet wijzigen') })

  const rows = []
  for (const sid of p_students) {
    for (const dag of dagen(p_van, p_tot)) {
      if (!p_weekend && isoDow(dag) >= 6) continue
      for (let n = 1; n <= 10; n++) {
        if (dag === p_van && n < vanaf) continue
        if (dag === p_tot && n > totUur) continue
        rows.push({ student_id: String(sid).toLowerCase(), date: dag, slot_id: `u${n}`, color: p_kleur, note })
      }
    }
  }
  const metToets = new Set()
  const ingevuld = await ctx.db.tx(async (tdb) => schrijfPlanning({ ...ctx, db: tdb }, rows, {
    skip: (o) => { if (o?.color === 'yellow') { metToets.add(o.student_id); return true } return false },
  }))
  return [{ ingevuld, leerlingen_met_toets: [...metToets] }]
}

// ── Verlof ────────────────────────────────────────────────────────────────

const verlofKleur = (r) => ({ wedstrijd: 'purple', toernooi: 'orange', training: 'red' }[r] ?? 'rose')
const verlofNotitie = (r, t) => `Verlof: ${({ wedstrijd: 'wedstrijd', toernooi: 'toernooi', training: 'training' }[r] ?? 'overig')}${String(t ?? '').trim() ? ` – ${String(t).trim()}` : ''}`.slice(0, 200)

function verlofUren(v) {
  const out = []
  for (const dag of dagen(v.datum_van, v.datum_tot)) {
    for (let n = 1; n <= 10; n++) {
      const slot = `u${n}`
      if (!v.hele_dag && Array.isArray(v.slot_ids)) {
        if (!v.slot_ids.includes(slot)) continue
      } else {
        if (dag === v.datum_van && n < (v.vanaf_uur ?? 1)) continue
        if (dag === v.datum_tot && n > (v.tot_uur ?? 10)) continue
      }
      out.push({ date: dag, slot_id: slot })
    }
  }
  return out
}

async function verlofLaden(tctx, id) {
  const q = tctx.db.q, P = params()
  const [v] = await all(tctx, 'verlof_aanvragen', `SELECT * FROM ${q('verlof_aanvragen')} WHERE ${q('id')} = ${P.add(id)}`, P)
  if (!v || v.school_id !== tctx.school) throw badRequest('Aanvraag niet gevonden')
  return v
}

async function verlofBijwerken(tctx, id, velden) {
  const q = tctx.db.q, P = params()
  const sets = Object.entries(velden).map(([k, v]) => `${q(k)} = ${P.add(typeof v === 'boolean' && tctx.db.dialect === 'sqlite' ? (v ? 1 : 0) : v)}`).join(', ')
  await tctx.db.query(`UPDATE ${q('verlof_aanvragen')} SET ${sets} WHERE ${q('id')} = ${P.add(id)}`, P.values)
  return verlofLaden(tctx, id)
}

// Zet het verlof in de planner; true = er stond een toets die is overgeslagen
async function verlofVulPlanner(tctx, v, ookToetsen) {
  let toets = false
  const rows = verlofUren(v).map(u => ({ student_id: v.student_id, ...u, color: verlofKleur(v.reden), note: verlofNotitie(v.reden, v.toelichting) }))
  await schrijfPlanning(tctx, rows, {
    skip: (o) => { if (!ookToetsen && o?.color === 'yellow') { toets = true; return true } return false },
  })
  return toets
}

async function magVerlof(tctx, v, wat) {
  if (!tctx.heeftRecht('verlof_beoordelen')) throw badRequest(`Je mag deze aanvraag niet ${wat}`)
  await checkLeerlingen(tctx, [v.student_id]).catch(() => { throw badRequest(`Je mag deze aanvraag niet ${wat}`) })
}

async function verlof_beoordelen(ctx, { p_id, p_akkoord, p_opmerking }) {
  return ctx.db.tx(async (tdb) => {
    const tctx = { ...ctx, db: tdb }
    const v = await verlofLaden(tctx, p_id)
    await magVerlof(tctx, v, 'beoordelen')
    if (v.status !== 'aangevraagd') throw badRequest('Deze aanvraag is al beoordeeld')
    const toets = p_akkoord ? await verlofVulPlanner(tctx, v, false) : false
    return verlofBijwerken(tctx, p_id, {
      status: p_akkoord ? 'goedgekeurd' : 'afgewezen',
      toets_herplannen: toets,
      beoordeeld_door: ctx.user.id, beoordeeld_op: nowIso(), beoordeeld_door_naam: ctx.voornaam,
      opmerking_begeleider: String(p_opmerking ?? '').trim().slice(0, 300) || null,
    })
  })
}

async function verlof_intrekken(ctx, { p_id }) {
  const q = ctx.db.q, P = params()
  const r = await ctx.db.query(
    `UPDATE ${q('verlof_aanvragen')} SET ${q('status')} = 'ingetrokken' WHERE ${q('id')} = ${P.add(p_id)} AND ${q('status')} = 'aangevraagd'
       AND ${q('student_id')} IN (SELECT ${q('id')} FROM ${q('students')} WHERE ${q('user_id')} = ${P.add(ctx.user?.id ?? '00000000-0000-0000-0000-000000000000')})`, P.values)
  if (!r.rowsAffected) throw badRequest('Deze aanvraag kan niet meer worden ingetrokken')
  return null
}

async function verlof_toets_afgerond(ctx, { p_id }) {
  return ctx.db.tx(async (tdb) => {
    const tctx = { ...ctx, db: tdb }
    const v = await verlofLaden(tctx, p_id)
    await magVerlof(tctx, v, 'afronden')
    if (v.status !== 'goedgekeurd' || !v.toets_herplannen) throw badRequest('Bij deze aanvraag hoeft geen toets herpland te worden')
    await verlofVulPlanner(tctx, v, true)
    return verlofBijwerken(tctx, p_id, { toets_herplannen: false, toets_afgerond_op: nowIso() })
  })
}

async function verlof_toets_verplaatsen(ctx, { p_id, p_van_datum, p_van_slots, p_naar_datum, p_naar_slots }) {
  return ctx.db.tx(async (tdb) => {
    const tctx = { ...ctx, db: tdb }
    const q = tdb.q
    const v = await verlofLaden(tctx, p_id)
    await magVerlof(tctx, v, 'verplaatsen')
    if (v.status !== 'goedgekeurd' || !v.toets_herplannen) throw badRequest('Bij deze aanvraag hoeft geen toets herpland te worden')
    const van = Array.isArray(p_van_slots) ? p_van_slots : [], naar = Array.isArray(p_naar_slots) ? p_naar_slots : []
    if (van.length < 1 || van.length > 4 || van.length !== naar.length) throw badRequest('Kies evenveel uren als de toets duurt')
    const vandaag = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })
    if (p_naar_datum < vandaag) throw badRequest('Kies een dag vanaf vandaag')

    const uren = verlofUren(v)
    const P = params()
    const bestaand = await all(tctx, 'schedule_entries', `SELECT * FROM ${q('schedule_entries')} WHERE ${q('student_id')} = ${P.add(v.student_id)} AND ${q('date')} IN (${P.add(p_van_datum)}, ${P.add(p_naar_datum)})`, P)
    const op = (d, s) => bestaand.find(e => e.date === d && e.slot_id === s)
    for (const s of van) {
      if (!uren.some(u => u.date === p_van_datum && u.slot_id === s) || op(p_van_datum, s)?.color !== 'yellow') {
        throw badRequest('Op dit uur staat geen toets binnen het verlof')
      }
    }
    const note = op(p_van_datum, van[0])?.note
    for (const s of naar) {
      if (!/^u([1-9]|10)$/.test(s)) throw badRequest('Kies een lesuur')
      const e = op(p_naar_datum, s)
      if (e && e.color && e.color !== 'green') throw badRequest('Op dit uur is de leerling niet beschikbaar')
    }
    const oudeToets = van.map(s => op(p_van_datum, s))
    await schrijfPlanning(tctx, [
      ...naar.map((s, i) => ({
        student_id: v.student_id, date: p_naar_datum, slot_id: s, color: 'yellow', note: note ?? 'Toets',
        toets_begin: oudeToets[i]?.toets_begin ?? null, toets_minuten: oudeToets[i]?.toets_minuten ?? null,
      })),
      ...van.map(s => ({ student_id: v.student_id, date: p_van_datum, slot_id: s, color: verlofKleur(v.reden), note: verlofNotitie(v.reden, v.toelichting), toets_begin: null, toets_minuten: null })),
    ])
    // Staan er nog toetsen binnen het verlof?
    const P2 = params()
    const nogToets = await all(tctx, 'schedule_entries', `SELECT ${q('date')}, ${q('slot_id')} FROM ${q('schedule_entries')} WHERE ${q('student_id')} = ${P2.add(v.student_id)} AND ${q('color')} = 'yellow' AND ${q('date')} >= ${P2.add(v.datum_van)} AND ${q('date')} <= ${P2.add(v.datum_tot)}`, P2)
    const resterend = nogToets.some(e => uren.some(u => u.date === e.date && u.slot_id === e.slot_id))
    return verlofBijwerken(tctx, p_id, resterend
      ? { toets_verplaatst_door_naam: ctx.voornaam }
      : { toets_herplannen: false, toets_afgerond_op: nowIso(), toets_verplaatst_door_naam: ctx.voornaam })
  })
}

// Verlof dat een begeleider namens de leerling invoert en meteen goedkeurt
// (weekplanning-app: "Verlof invoeren voor een leerling").
async function verlof_invoeren(ctx, a) {
  if (!ctx.heeftRecht('verlof_beoordelen')) throw badRequest('Geen rechten')
  await checkLeerlingen(ctx, [a.p_student])
  const { newId } = await import('./db.js')
  const id = newId()
  await ctx.db.tx(async (tdb) => {
    const q = tdb.q, P = params()
    const sqlite = tdb.dialect === 'sqlite'
    const b = (x) => (sqlite ? (x ? 1 : 0) : !!x)
    await tdb.query(`INSERT INTO ${q('verlof_aanvragen')} (${['id', 'school_id', 'student_id', 'aangevraagd_door', 'datum_van', 'datum_tot', 'hele_dag', 'vanaf_uur', 'tot_uur', 'reden', 'toelichting', 'status', 'toets_herplannen', 'created_at'].map(q).join(', ')})
      VALUES (${P.list([id, ctx.school, String(a.p_student).toLowerCase(), ctx.user.id, a.p_van, a.p_tot ?? a.p_van, b(a.p_hele_dag ?? true), a.p_vanaf_uur ?? null, a.p_tot_uur ?? null, String(a.p_reden ?? 'overig').slice(0, 40), String(a.p_toelichting ?? '').slice(0, 1000) || null, 'aangevraagd', b(false), nowIso()])})`, P.values)
  })
  return verlof_beoordelen(ctx, { p_id: id, p_akkoord: true, p_opmerking: a.p_opmerking ?? null })
}

// ── Aanwezigheid: export over een periode (weekplanning-app) ──────────────
// Per leerling per ISO-week: verwachte lesuren op school en hoeveel daarvan
// aanwezig / afwezig / met een wijziging zijn doorgegeven.
const WEG = ['red', 'purple', 'orange']      // training, wedstrijd, toernooi = niet op school

function isoWeek(ds) {
  const d = new Date(`${ds}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const j1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return `${d.getUTCFullYear()}-W${String(Math.ceil(((d - j1) / 864e5 + 1) / 7)).padStart(2, '0')}`
}

async function aanwezigheid_export(ctx, { p_van, p_tot }) {
  if (!ctx.heeftRecht('aanwezigheid')) throw badRequest('Geen rechten')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p_van ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(p_tot ?? '') || p_tot < p_van) throw badRequest('Ongeldige periode')
  const { zichtbareLeerlingenSql } = await import('./auth.js')
  const q = ctx.db.q
  let P = params()
  const sub = zichtbareLeerlingenSql(ctx, P)
  const leerlingen = await all(ctx, 'students', `SELECT ${q('id')}, ${q('name')}, ${q('klass')} FROM ${q('students')} WHERE ${q('id')} IN (${sub})`, P)
  const ids = new Set(leerlingen.map(s => s.id))
  // Afwezige lesuren per leerling per dag
  P = params()
  const sub2 = zichtbareLeerlingenSql(ctx, P)
  const weg = await raw(ctx, `SELECT ${q('student_id')} AS s, ${q('date')} AS d, COUNT(*) AS n FROM ${q('schedule_entries')}
    WHERE ${q('date')} >= ${P.add(p_van)} AND ${q('date')} <= ${P.add(p_tot)}
      AND ${q('slot_id')} IN ('u1','u2','u3','u4','u5','u6','u7','u8','u9','u10')
      AND ${q('color')} IN ('red','purple','orange') AND ${q('student_id')} IN (${sub2})
    GROUP BY ${q('student_id')}, ${q('date')}`, P)
  const wegMap = new Map(weg.map(r => [`${String(r.s).toLowerCase()}|${String(r.d instanceof Date ? r.d.toISOString() : r.d).slice(0, 10)}`, Number(r.n)]))
  P = params()
  const sub3 = zichtbareLeerlingenSql(ctx, P)
  const aanw = await all(ctx, 'aanwezigheid', `SELECT * FROM ${q('aanwezigheid')} WHERE ${q('datum')} >= ${P.add(p_van)} AND ${q('datum')} <= ${P.add(p_tot)} AND ${q('student_id')} IN (${sub3})`, P)
  const aanwMap = new Map(aanw.map(a => [`${a.student_id}|${a.datum}`, a]))
  // Vakanties tellen niet mee
  P = params()
  const vakanties = await all(ctx, 'spec_days', `SELECT * FROM ${q('spec_days')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND ${q('type')} = 'vakantie'`, P)
  const weken = []
  const rijen = Object.fromEntries(leerlingen.map(s => [s.id, { id: s.id, naam: s.name, klas: s.klass, verwacht: {}, aanwezig: {}, afwezig: {}, wijziging: {} }]))
  for (const dag of dagen(p_van, p_tot)) {
    if (isoDow(dag) >= 6) continue
    if (vakanties.some(v => dag >= v.date_from && dag <= v.date_to)) continue
    const wk = isoWeek(dag)
    if (!weken.includes(wk)) weken.push(wk)
    for (const id of ids) {
      const opSchool = 10 - (wegMap.get(`${id}|${dag}`) ?? 0)
      if (opSchool <= 0) continue
      const r = rijen[id]
      r.verwacht[wk] = (r.verwacht[wk] ?? 0) + opSchool
      const a = aanwMap.get(`${id}|${dag}`)
      if (!a) continue
      const status = a.status ?? (a.aanwezig ? 'ok' : 'nok')
      const veld = status === 'ok' ? 'aanwezig' : status === 'nok' ? 'afwezig' : 'wijziging'
      r[veld][wk] = (r[veld][wk] ?? 0) + opSchool
    }
  }
  return { weken, leerlingen: Object.values(rijen).sort((a, b) => a.naam.localeCompare(b.naam, 'nl')) }
}

// ── Wijzigingslog ─────────────────────────────────────────────────────────

async function wijzigingen_gezien(ctx) {
  if (!ctx.user) throw forbidden()
  const q = ctx.db.q, P = params()
  await ctx.db.query(`UPDATE ${q('users')} SET ${q('wijzigingen_gezien')} = ${P.add(nowIso())} WHERE ${q('id')} = ${P.add(ctx.user.id)}`, P.values)
  return null
}

export const RPCS = {
  rechten_van, beheer_leden, beheer_functie_leden, vergader_teamleden, toets_ontvangers,
  docenten_op_dag, docenten_voor_leerling, toetslokaal_dag, zet_pws_status,
  planning_groepswijziging, verlof_beoordelen, verlof_intrekken, verlof_toets_afgerond,
  verlof_toets_verplaatsen, verlof_invoeren, wijzigingen_gezien,
  zermelo_voor_leerling: zermeloVoorLeerling, aanwezigheid_export,
}

export async function handleRpc(ctx, name, args) {
  if (ctx.anon) throw Object.assign(new Error('Niet ingelogd'), { status: 401 })
  const fn = RPCS[name]
  if (!fn) throw badRequest(`Onbekende functie: ${name}`)
  return fn(ctx, args ?? {})
}

export { rechtenKaart, usersVanSchool, naamVan, verlofUren }
