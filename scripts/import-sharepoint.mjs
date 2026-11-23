// Importeert de gegevens van de oude weekplanning-app (SharePoint-lijst) in
// de nieuwe database.
//
//   node scripts/import-sharepoint.mjs weekplanning-export.json [--droog]
//
// Het exportbestand maak je met scripts/exporteer-weekplanning.js (zie daar).
// Database: AZURE_SQL_CONNECTION_STRING (Azure SQL) of SQLITE_PATH (lokaal).
// Zet de tabellen eerst klaar (database/schema.sql, of lokaal npm run dev:api).
//
// --droog: alleen tellen en melden, niets schrijven.
//
// Het script is bedoeld voor een lege database (of een met alleen de eerste
// beheerder). Bestaande leerlingen met dezelfde naam worden overgeslagen,
// zodat het nog eens draaien geen dubbele leerlingen geeft.
import { readFileSync } from 'node:fs'
import { getDb, newId, nowIso, params, convertIn } from '../api/src/lib/db.js'
import { TABLES } from '../api/src/lib/schema.js'
import { maakSchool, hashCode } from '../api/src/lib/auth.js'

const [bestand, ...vlaggen] = process.argv.slice(2)
const DROOG = vlaggen.includes('--droog')
if (!bestand) { console.error('Gebruik: node scripts/import-sharepoint.mjs weekplanning-export.json [--droog]'); process.exit(1) }

const ruw = JSON.parse(readFileSync(bestand, 'utf8'))
const bron = ruw.data ?? ruw
const lees = (k, standaard) => {
  const v = bron[k]
  if (v === undefined || v === null || v === '') return standaard
  if (typeof v !== 'string') return v
  try { return JSON.parse(v) } catch { return v }
}

// ── Constanten uit de oude app ────────────────────────────────────────────
const EXAM_CLASSES = ['JXT4', 'JXH5', 'JXV6']
const EXAM_PERIODS = ['E1', 'E2', 'E3']
const PREEXAM_PERIODS = ['P1.1', 'P1.2', 'P1.3', 'P2.1', 'P2.2', 'P2.3', 'P3.1', 'P3.2', 'P3.3']
const SUBJECTS = ['NE', 'EN', 'DU', 'FA', 'EC', 'BEC', 'BI', 'NA', 'SK', 'GS', 'AK', 'WiA', 'WiB']
const KLEUREN = new Set(['green', 'red', 'rose', 'blue', 'purple', 'yellow', 'orange'])
const LESUUR_START = { u1: '08:25', u2: '08:55', u3: '09:40', u4: '10:25', u5: '11:30', u6: '12:15', u7: '13:30', u8: '14:15', u9: '15:00', u10: '15:45' }
// Uren in de nieuwe planner (zelfde id's als de oude app, behalve het weekend)
const UREN = [
  ['mr1', 0, 60], ['mr2', 60, 120], ['mr3', 120, 180], ['mr4', 180, 240], ['mr5', 240, 300], ['mr6', 300, 360], ['mr7', 360, 420], ['mr8', 420, 480], ['mr9', 480, 505],
  ['u1', 505, 535], ['u2', 535, 580], ['u3', 580, 625], ['u4', 625, 670], ['u5', 690, 735], ['u6', 735, 780], ['u7', 810, 855], ['u8', 855, 900], ['u9', 900, 945], ['u10', 945, 990],
  ['ev1', 990, 1020], ['ev2', 1020, 1080], ['ev3', 1080, 1140], ['ev4', 1140, 1200], ['ev5', 1200, 1260], ['ev6', 1260, 1320], ['ev7', 1320, 1380], ['ev8', 1380, 1440],
]
const geldigUur = new Set(UREN.map(u => u[0]))

// ── Datums ────────────────────────────────────────────────────────────────
const p2 = (n) => String(n).padStart(2, '0')
const ds = (d) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`
function maandag(jaar, week) {
  const jan4 = new Date(Date.UTC(jaar, 0, 4))
  const off = (jan4.getUTCDay() + 6) % 7
  const m = new Date(jan4); m.setUTCDate(jan4.getUTCDate() - off + (week - 1) * 7)
  return m
}
const datumVan = (weekKey, di) => {
  const [j, w] = String(weekKey).split('-').map(Number)
  if (!j || !w) return null
  const d = maandag(j, w); d.setUTCDate(d.getUTCDate() + Number(di))
  return ds(d)
}
function isoWeekKey(datum) {
  const d = new Date(`${datum}T12:00:00Z`)
  const thu = new Date(d); thu.setUTCDate(d.getUTCDate() + 3 - (d.getUTCDay() + 6) % 7)
  const jan4 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 4))
  const week = 1 + Math.round(((thu - jan4) / 864e5 - 3 + (jan4.getUTCDay() + 6) % 7) / 7)
  return `${thu.getUTCFullYear()}-${week}`
}
const uurNr = (slot) => (/^u(\d+)$/.exec(slot ?? '') ? Number(RegExp.$1) : null)
const naarMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0) }

function toetsNotitie({ vak, onderwerp, minuten, pta }) {
  const kern = `Toets ${String(vak || '').trim()}${onderwerp?.trim() ? ` – ${onderwerp.trim()}` : ''}`
  const staart = ` (${minuten} min${pta ? ', PTA' : ''})`
  return kern.slice(0, 200 - staart.length) + staart
}

// ── Database ──────────────────────────────────────────────────────────────
const db = await getDb()
const q = db.q
const teller = {}
const tel = (k, n = 1) => { teller[k] = (teller[k] ?? 0) + n }
const waarschuwingen = []

async function rij(table, obj) {
  tel(table)
  if (DROOG) return
  const cols = TABLES[table].cols
  const vals = {}
  for (const [k, v] of Object.entries(obj)) if (cols[k] && v !== undefined) vals[k] = convertIn(cols[k].type, v, db.dialect)
  const P = params()
  const keys = Object.keys(vals)
  await db.query(`INSERT INTO ${q(table)} (${keys.map(q).join(', ')}) VALUES (${keys.map(k => P.add(vals[k])).join(', ')})`, P.values)
}
async function bulk(table, objs) {
  tel(table, objs.length)
  if (DROOG || !objs.length) return
  const cols = TABLES[table].cols
  const keys = [...new Set(objs.flatMap(o => Object.keys(o)))].filter(k => cols[k])
  const types = Object.fromEntries(keys.map(k => [k, cols[k].type]))
  const rows = objs.map(o => Object.fromEntries(keys.map(k => [k, o[k] === undefined ? null : db.dialect === 'mssql' && ['date', 'ts', 'time'].includes(types[k]) ? o[k] : convertIn(types[k], o[k] ?? null, db.dialect)])))
  await db.bulkInsert(table, keys, rows, types)
}
async function een(sql, P) { return (await db.query(sql, P?.values ?? {})).rows[0] ?? null }

// ── 1. School en schooljaar ───────────────────────────────────────────────
const schoolNaam = lees('wp_schoolName', 'Mijn school')
let org = await een(`SELECT ${q('id')} AS id FROM ${q('organizations')}`)
let schoolId = org ? String(org.id).toLowerCase() : null
if (!schoolId) {
  if (DROOG) schoolId = newId()
  else schoolId = await maakSchool(db, schoolNaam)
  tel('organizations')
}
const jaarLabel = lees('wp_year', '2026/2027')
const jaarVan = lees('wp_yearFrom', '') || null
const jaarTot = lees('wp_yearTo', '') || null
if (!DROOG) {
  const P = params()
  const logo = lees('wp_schoolLogo', '') || null
  const display = lees('wp_displayPw', '')
  await db.query(`UPDATE ${q('organizations')} SET ${q('name')} = ${P.add(schoolNaam)}, ${q('school_year')} = ${P.add(jaarLabel)}, ${q('year_from')} = ${P.add(jaarVan)}, ${q('year_to')} = ${P.add(jaarTot)}${logo ? `, ${q('logo_url')} = ${P.add(logo)}` : ''}${display && display.length >= 6 ? `, ${q('display_code_hash')} = ${P.add(hashCode(display))}` : ''} WHERE ${q('id')} = ${P.add(schoolId)}`, P.values)
}
const jaarId = newId()
await rij('school_years', { id: jaarId, school_id: schoolId, label: jaarLabel, year_from: jaarVan, year_to: jaarTot, created_at: nowIso() })

// Periodetypes: examenklassen (E1–E3) en voorexamenklassen (P1.1–P3.3)
const periodes = lees('wp_periods', {})
const typeExamen = newId(), typeVoor = newId()
await rij('school_period_types', { id: typeExamen, school_id: schoolId, name: 'Examenklas', sort_order: 1, created_at: nowIso() })
await rij('school_period_types', { id: typeVoor, school_id: schoolId, name: 'Voorexamen', sort_order: 2, created_at: nowIso() })
const periodeId = {}   // 'E1' → uuid
for (const [lijst, type, data] of [[EXAM_PERIODS, typeExamen, periodes.exam ?? {}], [PREEXAM_PERIODS, typeVoor, periodes.preexam ?? {}]]) {
  for (const p of lijst) {
    periodeId[p] = newId()
    await rij('school_periods', {
      id: periodeId[p], school_id: schoolId, period_key: newId(), name: `Periode ${p.replace(/^E/, '')}`,
      date_from: data[p]?.from || null, date_to: data[p]?.to || null, school_year_id: jaarId, period_type_id: type,
    })
  }
}

// Vakanties en studiedagen
for (const sd of lees('wp_specDays', [])) {
  if (!sd.from) continue
  await rij('spec_days', { id: newId(), school_id: schoolId, name: sd.name || sd.type, type: sd.type === 'studiedag' ? 'studiedag' : 'vakantie', date_from: sd.from, date_to: sd.to || sd.from, school_year_id: jaarId })
}

// ── 2. Leerlingen ─────────────────────────────────────────────────────────
const leerlingenOud = lees('wp_students', [])
const klassen = lees('wp_klassen', [])
const klasNaam = Object.fromEntries(klassen.map(k => [k.id, k.naam]))
const roleMap = lees('wp_roleMap', {})
const emailVanLeerling = {}
for (const [email, m] of Object.entries(roleMap)) if (m?.role === 'leerling' && m.studentId) emailVanLeerling[m.studentId] = email.toLowerCase()

const bestaand = new Set((await db.query(`SELECT ${q('name')} AS n FROM ${q('students')} WHERE ${q('school_id')} = @p0`, { p0: schoolId })).rows.map(r => r.n))
const sid = {}           // oud id → nieuw uuid
const alleVakken = new Set(SUBJECTS)
for (const s of leerlingenOud) {
  if (!s?.id || !s.name) continue
  if (bestaand.has(s.name)) { waarschuwingen.push(`Leerling ${s.name} bestaat al: overgeslagen.`); continue }
  sid[s.id] = newId()
  const klass = (s.klasId && klasNaam[s.klasId]) || s.klass || null
  const examen = EXAM_CLASSES.includes(s.klass)
  let vakken = [], perPeriode = {}
  if (Array.isArray(s.vakken)) vakken = s.vakken
  else if (s.vakken && typeof s.vakken === 'object') {
    for (const [p, lijst] of Object.entries(s.vakken)) {
      if (!Array.isArray(lijst)) continue
      lijst.forEach(v => vakken.includes(v) || vakken.push(v))
      if (periodeId[p]) perPeriode[periodeId[p]] = lijst
    }
  }
  vakken.forEach(v => alleVakken.add(v))
  const dots = Array.isArray(s.pwsDots) ? s.pwsDots : null
  await rij('students', {
    id: sid[s.id], school_id: schoolId, name: s.name, klass, year: s.year ?? null, sport: s.sport || null,
    email: emailVanLeerling[s.id] ?? null, pws_active: s.pws !== false,
    pws_status: dots ? dots.slice(0, 5).map(x => (x >= 2 ? 'g' : x === 1 ? 'o' : 'r')).join('').padEnd(5, 'r') : null,
    period_structure: 'regulier', period_type_id: examen ? typeExamen : typeVoor,
    vakken, vakken_per_periode: perPeriode, created_at: nowIso(),
  })
}
for (const v of alleVakken) {
  const P = params()
  const er = await een(`SELECT ${q('id')} AS id FROM ${q('school_subjects')} WHERE ${q('school_id')} = ${P.add(schoolId)} AND ${q('code')} = ${P.add(v)}`, P)
  if (!er) await rij('school_subjects', { id: newId(), school_id: schoolId, code: v, enabled: true, is_custom: !SUBJECTS.includes(v), created_at: nowIso() })
}

// ── 3. Gebruikers en rollen ───────────────────────────────────────────────
const userId = {}
async function gebruiker(email) {
  email = String(email).trim().toLowerCase()
  if (!email.includes('@')) return null
  if (userId[email]) return userId[email]
  const P = params()
  const er = await een(`SELECT ${q('id')} AS id FROM ${q('users')} WHERE ${q('email')} = ${P.add(email)}`, P)
  if (er) return (userId[email] = String(er.id).toLowerCase())
  userId[email] = newId()
  await rij('users', { id: userId[email], email, created_at: nowIso() })
  return userId[email]
}
const rollen = new Map()   // email → { role, vak, studentId }
for (const [email, m] of Object.entries(roleMap)) if (m?.role) rollen.set(email.toLowerCase(), m)
for (const e of lees('wp_superadmins', [])) rollen.set(String(e).toLowerCase(), { role: 'admin' })
for (const k of klassen) for (const e of k.mentoren ?? []) if (!rollen.has(e.toLowerCase())) rollen.set(e.toLowerCase(), { role: 'coach' })
for (const s of leerlingenOud) for (const e of s.coaches ?? []) if (!rollen.has(String(e).toLowerCase())) rollen.set(String(e).toLowerCase(), { role: 'coach' })

const functieId = {}
for (const r of (await db.query(`SELECT ${q('id')} AS id, ${q('sleutel')} AS s FROM ${q('functies')} WHERE ${q('school_id')} = @p0`, { p0: schoolId })).rows) functieId[r.s] = String(r.id).toLowerCase()

for (const [email, m] of rollen) {
  const rol = ['admin', 'coordinator', 'coach', 'docent', 'leerling', 'ouder'].includes(m.role) ? m.role : null
  if (!rol) { waarschuwingen.push(`Rol "${m.role}" van ${email} is onbekend: overgeslagen.`); continue }
  const uid = await gebruiker(email)
  if (!uid) continue
  const P = params()
  if (await een(`SELECT ${q('id')} AS id FROM ${q('user_roles')} WHERE ${q('user_id')} = ${P.add(uid)}`, P)) continue
  const studentId = m.studentId ? sid[m.studentId] ?? null : null
  await rij('user_roles', {
    id: newId(), user_id: uid, school_id: schoolId, role: rol, subject: m.vak ?? null,
    student_id: ['leerling', 'ouder'].includes(rol) ? studentId : null, functie_id: functieId[rol] ?? null, created_at: nowIso(),
  })
  if (rol === 'leerling' && studentId && !DROOG) {
    const P2 = params()
    await db.query(`UPDATE ${q('students')} SET ${q('user_id')} = ${P2.add(uid)} WHERE ${q('id')} = ${P2.add(studentId)}`, P2.values)
  }
  if (rol === 'docent' && m.vak) await rij('docent_vakken', { user_id: uid, school_id: schoolId, vakken: [m.vak], updated_at: nowIso() })
}

// Toegang: mentoren per klas en coaches per leerling
for (const k of klassen) {
  for (const e of k.mentoren ?? []) {
    const uid = await gebruiker(e)
    if (uid && k.naam) await rij('begeleider_toegang', { id: newId(), school_id: schoolId, user_id: uid, klass: k.naam, created_at: nowIso() })
  }
}
for (const s of leerlingenOud) {
  for (const e of s.coaches ?? []) {
    const uid = await gebruiker(e)
    if (uid && sid[s.id]) await rij('begeleider_toegang', { id: newId(), school_id: schoolId, user_id: uid, student_id: sid[s.id], created_at: nowIso() })
  }
}

// ── 4. Planning ───────────────────────────────────────────────────────────
// De oude app bewaart per leerling een standaardweek (std) en afwijkingen per
// week (ovr). De nieuwe planner heeft per datum een regel; daarom wordt elke
// schooldag van het schooljaar uitgeschreven, met opmerkingen en toetsen.
const stuData = lees('wp_stuData', {})
const vandaag = ds(new Date())
const vanaf = jaarVan || (() => { const n = new Date(); return `${n.getUTCMonth() >= 7 ? n.getUTCFullYear() : n.getUTCFullYear() - 1}-08-01` })()
const tot = jaarTot || (() => { const n = new Date(); return `${n.getUTCMonth() >= 7 ? n.getUTCFullYear() + 1 : n.getUTCFullYear()}-07-31` })()
let weekendOvergeslagen = 0
const planningRijen = [], standaardRijen = [], gesprekken = []

for (const [oudId, d] of Object.entries(stuData)) {
  const studentId = sid[oudId]
  if (!studentId || !d) continue
  const std = d.std ?? {}, ovr = d.ovr ?? {}, notes = d.notes ?? {}, toets = d.toets ?? {}
  // Standaardrooster
  for (const [di, uren] of Object.entries(std)) {
    if (Number(di) > 4) continue
    for (const [slot, kleur] of Object.entries(uren ?? {})) {
      if (KLEUREN.has(kleur) && geldigUur.has(slot)) standaardRijen.push({ id: newId(), student_id: studentId, day_of_week: Number(di), slot_id: slot, color: kleur, updated_at: nowIso() })
    }
  }
  // Toetsen per dag: welke uren raakt elke toets?
  const toetsUren = {}   // 'datum|slot' → { begin, minuten, note, onder }
  for (const [wk, dagen] of Object.entries(toets)) {
    for (const [di, perUur] of Object.entries(dagen ?? {})) {
      const datum = datumVan(wk, di)
      if (!datum) continue
      for (const [slot, t] of Object.entries(perUur ?? {})) {
        if (!t?.subject && !t?.duration) continue
        const begin = t.startTime || LESUUR_START[slot] || null
        const minuten = Number(t.duration) || 45
        if (!begin) continue
        const van = naarMin(begin), eind = van + minuten
        const note = toetsNotitie({ vak: t.subject || 'toets', onderwerp: t.onderwerp || t.topic || '', minuten, pta: !!t.pta })
        for (const [uid, a, b] of UREN) {
          if (a < eind && b > van) toetsUren[`${datum}|${uid}`] = { begin: `${p2(Math.floor(van / 60))}:${p2(van % 60)}:00`, minuten, note, onder: t.under ?? null }
        }
      }
    }
  }
  // Dag voor dag uitschrijven
  for (let dt = new Date(`${vanaf}T12:00:00Z`), eind = new Date(`${tot}T12:00:00Z`); dt <= eind; dt.setUTCDate(dt.getUTCDate() + 1)) {
    const datum = ds(dt)
    const di = (dt.getUTCDay() + 6) % 7
    const wk = isoWeekKey(datum)
    const o = ovr[wk]?.[di] ?? {}
    const s = di <= 4 ? (std[di] ?? {}) : {}
    const slots = new Set([...Object.keys(s), ...Object.keys(o), ...Object.keys(notes[wk]?.[di] ?? {})])
    for (const [k, t] of Object.entries(toetsUren)) if (k.startsWith(`${datum}|`)) slots.add(k.split('|')[1])
    for (const slot of slots) {
      if (!geldigUur.has(slot)) { if (/^we/.test(slot)) weekendOvergeslagen++; continue }
      let kleur = slot in o ? o[slot] : s[slot]
      if (!KLEUREN.has(kleur)) kleur = null
      const t = toetsUren[`${datum}|${slot}`]
      const notitieCel = notes[wk]?.[di]?.[slot]
      let note = notitieCel ? (typeof notitieCel === 'object' ? notitieCel[kleur ?? '_'] ?? notitieCel._ ?? Object.values(notitieCel)[0] : notitieCel) : null
      if (t) { kleur = 'yellow'; note = t.note }
      if (!kleur && !note) continue
      planningRijen.push({
        id: newId(), student_id: studentId, date: datum, slot_id: slot, color: kleur, note: note ? String(note).slice(0, 1000) : null,
        toets_begin: t?.begin ?? null, toets_minuten: t?.minuten ?? null, onder_kleur: t?.onder && KLEUREN.has(t.onder) ? t.onder : null,
        updated_at: nowIso(),
      })
    }
  }
  // Coachgesprekken
  for (const g of d.gesprekken ?? []) {
    gesprekken.push({
      id: newId(), student_id: studentId, school_id: schoolId, talk_date: g.date || vandaag, week_key: g.week ? String(g.week) : null,
      coach_name: g.coachName || null, wellbeing_me: g.w_algemeen || null, wellbeing_sport: g.w_sport || null, wellbeing_school: g.w_school || null,
      contract_me: g.cn_algemeen || null, contract_sport: g.cn_sport || null, contract_school: g.cn_school || null, contract_overig: g.cn_overig || null,
      subject_results: Object.entries(g.vakken ?? {}).map(([vak, v]) => ({ vak, status: v?.status || null, opmerking: v?.notitie || '' })),
      general_note: g.opmerkingen || null, created_at: nowIso(), updated_at: nowIso(),
    })
  }
}
await bulk('default_schedules', standaardRijen)
await bulk('schedule_entries', planningRijen)
for (const g of gesprekken) await rij('coach_talks', g)
if (weekendOvergeslagen) waarschuwingen.push(`${weekendOvergeslagen} weekenduren uit de oude app zijn overgeslagen (de nieuwe planner heeft andere weekenduren).`)

// ── 5. Overige onderdelen ─────────────────────────────────────────────────
const redenUitKleur = { purple: 'wedstrijd', orange: 'toernooi', red: 'training' }
for (const v of lees('wp_verlof', [])) {
  const studentId = sid[v.studentId]
  if (!studentId || !v.van) continue
  await rij('verlof_aanvragen', {
    id: newId(), school_id: schoolId, student_id: studentId, datum_van: v.van, datum_tot: v.tot || v.van,
    hele_dag: !v.vanSlot && !v.totSlot, vanaf_uur: uurNr(v.vanSlot), tot_uur: uurNr(v.totSlot),
    reden: redenUitKleur[v.reden] ?? 'overig', toelichting: v.toelichting || null,
    status: ['aangevraagd', 'goedgekeurd', 'afgewezen', 'ingetrokken'].includes(v.status) ? v.status : 'aangevraagd',
    toets_herplannen: false, beoordeeld_door_naam: v.beoordeeldDoor ? String(v.beoordeeldDoor).split('@')[0] : null,
    beoordeeld_op: v.beoordeeldOp || null, created_at: v.aangevraagdOp || nowIso(),
  })
}
for (const z of lees('wp_ziek', [])) {
  const studentId = sid[z.studentId]
  if (!studentId || !z.van) continue
  await rij('ziekmeldingen', { id: newId(), school_id: schoolId, student_id: studentId, van: z.van, tot: z.tot || z.van, toelichting: z.toelichting || null, gemeld_door_naam: z.gemeldDoor || null, gemeld_op: z.gemeldOp || nowIso() })
}
for (const c of lees('wp_cijfers', [])) {
  const studentId = sid[c.studentId]
  if (!studentId || !c.vak) continue
  await rij('cijfers', {
    id: newId(), school_id: schoolId, student_id: studentId, vak: c.vak, cijfer: c.cijfer != null && c.cijfer !== '' ? String(c.cijfer).slice(0, 10) : null,
    onderwerp: c.onderwerp || null, pta: !!c.pta, weging: Number(String(c.weging ?? 1).replace(',', '.')) || 1,
    ingevoerd_door_naam: c.docentVak || null, created_at: c.ts || nowIso(),
  })
}
for (const h of lees('wp_huiswerk', [])) {
  const studentId = sid[h.studentId]
  if (!studentId || !h.vak) continue
  const datum = h.weekKey != null && h.di != null ? datumVan(h.weekKey, h.di) : null
  await rij('huiswerk_cards', { id: newId(), student_id: studentId, vak: h.vak, opmerking: h.opmerking || null, date: datum, slot_id: datum ? h.slotId : null, created_at: h.ts ? new Date(h.ts).toISOString() : nowIso() })
}
const aanwRijen = []
for (const [wk, dagen] of Object.entries(lees('wp_aanw', {}))) {
  for (const [di, perLln] of Object.entries(dagen ?? {})) {
    const datum = datumVan(wk, di)
    if (!datum) continue
    for (const [oud, a] of Object.entries(perLln ?? {})) {
      if (!sid[oud] || !a?.status) continue
      aanwRijen.push({ student_id: sid[oud], datum, aanwezig: a.status !== 'nok', status: a.status, notitie: a.note || null, updated_at: nowIso() })
    }
  }
}
await bulk('aanwezigheid', aanwRijen)
for (const v of lees('wp_verg', [])) {
  if (!v?.date) continue
  const tekst = ['puntenVorige', 'leerlingen', 'anderezaken', 'vakdocenten', 'ontwikkeling']
    .map(k => (typeof v[k] === 'string' && v[k].trim() ? `${k}:\n${v[k].trim()}` : null)).filter(Boolean).join('\n\n')
  await rij('vergaderingen', { id: newId(), school_id: schoolId, datum: v.date, onderwerp: `Vergadering week ${v.week ?? ''}`.trim(), notities: tekst || null, inhoud: { geimporteerd: v }, soort: 'team', deelnemers: [], gemaakt_door_naam: 'Import', created_at: nowIso(), updated_at: nowIso() })
}
for (const t of lees('wp_toetsenImport', [])) {
  if (t._verborgen || t._handmatig) continue
  await rij('toetsen_import', {
    id: newId(), school_id: schoolId, student_naam: t.studentNaam || null, klas: t.klas || null, vak: t.vak || null,
    datum: t.datum || null, tijdstip: t.tijdstip || null, duur_minuten: t._dur || null, lokaal: t.lokaal || null, onderwerp: t.onderwerp || null,
    bron: 'import weekplanning', status: t.status === 'gepland' ? 'gepland' : 'open', student_id: sid[t.matchedStudentId] ?? null, created_at: nowIso(),
  })
}
const tl = lees('wp_toetslokaal', null)
if (tl?.plekken && !DROOG) {
  const P = params()
  await db.query(`UPDATE ${q('toetslokaal')} SET ${q('plekken')} = ${P.add(Number(tl.plekken))} WHERE ${q('school_id')} = ${P.add(schoolId)}`, P.values)
}
const zrm = lees('wp_zermelo', null)
if (zrm?.portal) {
  await rij('zermelo_instellingen', { school_id: schoolId, actief: false, portal: zrm.portal, docenten: zrm.docenten ?? [], vak_map: zrm.vakMap ?? {}, klas_map: zrm.klasMap ?? {}, updated_at: nowIso() })
  waarschuwingen.push('Zermelo: portaal en docenten zijn overgenomen. Het token stond alleen in de browser; vul in Instellingen → Zermelo een nieuwe koppelcode in en zet de koppeling aan.')
}
if (lees('wp_besch', null)) waarschuwingen.push('De beschikbaarheid per vak uit de oude app is niet overgenomen: in de nieuwe app vult elke docent zijn eigen lesrooster en beschikbaarheid in.')
if (lees('wp_teacherPw', null) || lees('wp_stuPw', null)) waarschuwingen.push('Wachtwoorden zijn niet overgenomen: iedereen logt nu in met het Microsoft-schoolaccount. Ouders krijgen een code via Leerlingen → Ouders.')

// ── Klaar ─────────────────────────────────────────────────────────────────
console.log(`\n${DROOG ? 'DROOG (er is niets geschreven)' : 'Import klaar'} — ${schoolNaam}, schooljaar ${jaarLabel} (${vanaf} t/m ${tot})`)
for (const [t, n] of Object.entries(teller).sort()) console.log(`  ${t.padEnd(22)} ${n}`)
if (waarschuwingen.length) { console.log('\nLet op:'); waarschuwingen.forEach(w => console.log(`  - ${w}`)) }
await db.close?.()
