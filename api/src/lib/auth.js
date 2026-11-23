// Wie doet de aanvraag? Bouwt de context (ctx) waarmee de API toegang bepaalt.
//
// Twee manieren van inloggen:
//  1. Microsoft (Entra ID) via de ingebouwde inlog van Azure Static Web Apps.
//     SWA zet dan de header x-ms-client-principal (base64-JSON); die kan een
//     bezoeker niet zelf meesturen, SWA overschrijft hem.
//  2. Een code (klasscherm of ouder): POST /api/code-login geeft een
//     ondertekend toegangsbewijs terug dat de browser meestuurt als
//     x-wp-token. Ondertekend met CODE_TOKEN_SECRET (app-instelling).
import { createHmac, timingSafeEqual, scryptSync, randomBytes } from 'node:crypto'
import { getDb, newId, nowIso, params, selectRows, forbidden } from './db.js'

export const RECHTEN = [
  'planner_bekijken', 'planner_bewerken', 'huiswerk_bekijken', 'beschikbaarheid',
  'coachgesprek', 'vergadering', 'verlof_beoordelen', 'aanwezigheid', 'toetslokaal',
  'leerlingen_beheren', 'instellingen', 'alle_leerlingen',
  // Uit de weekplanning-app
  'ziek_melden', 'cijfers',
]

export const STANDAARD_FUNCTIES = [
  ['coordinator', 'Coördinator', 'coordinator', ['planner_bekijken', 'planner_bewerken', 'huiswerk_bekijken', 'coachgesprek', 'vergadering', 'verlof_beoordelen', 'aanwezigheid', 'toetslokaal', 'leerlingen_beheren', 'instellingen', 'ziek_melden', 'cijfers', 'alle_leerlingen'], 10],
  ['coach', 'Coach', 'coach', ['planner_bekijken', 'planner_bewerken', 'huiswerk_bekijken', 'coachgesprek', 'vergadering', 'verlof_beoordelen', 'aanwezigheid', 'toetslokaal', 'ziek_melden', 'cijfers'], 20],
  ['docent', 'Docent', 'docent', ['planner_bekijken', 'beschikbaarheid', 'toetslokaal', 'aanwezigheid', 'cijfers'], 30],
  ['teamleider', 'Teamleider', 'coach', ['planner_bekijken', 'huiswerk_bekijken', 'coachgesprek', 'vergadering', 'verlof_beoordelen', 'aanwezigheid', 'toetslokaal', 'ziek_melden', 'alle_leerlingen'], 40],
  ['directeur', 'Directeur', 'coach', ['planner_bekijken', 'huiswerk_bekijken', 'vergadering', 'toetslokaal', 'alle_leerlingen'], 50],
  ['ouder', 'Ouder', 'ouder', ['planner_bekijken', 'huiswerk_bekijken'], 90],
]

const STAF = ['coordinator', 'coach', 'docent']
const ROL_VOLGORDE = ['admin', 'coordinator', 'coach', 'docent', 'ouder', 'leerling']

// ── Toegangsbewijs voor codes ─────────────────────────────────────────────

function secret() {
  const s = process.env.CODE_TOKEN_SECRET
  if (!s || s.length < 16) throw Object.assign(new Error('CODE_TOKEN_SECRET ontbreekt (minstens 16 tekens).'), { status: 500 })
  return s
}
const b64u = (buf) => Buffer.from(buf).toString('base64url')

export function signToken(payload, uren = 12) {
  const body = b64u(JSON.stringify({ ...payload, exp: Date.now() + uren * 3600e3 }))
  const sig = b64u(createHmac('sha256', secret()).update(body).digest())
  return `${body}.${sig}`
}

export function verifyToken(token) {
  if (!token || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  const expect = createHmac('sha256', secret()).update(body).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString())
    return p.exp > Date.now() ? p : null
  } catch { return null }
}

// Codes worden alleen gehasht bewaard
export function hashCode(code) {
  const salt = randomBytes(12).toString('base64url')
  return `${salt}$${scryptSync(String(code), salt, 32).toString('base64url')}`
}
export function checkCode(code, hash) {
  if (!hash || !code) return false
  const [salt, h] = hash.split('$')
  const a = scryptSync(String(code), salt, 32), b = Buffer.from(h, 'base64url')
  return a.length === b.length && timingSafeEqual(a, b)
}

// ── Principal uit SWA ─────────────────────────────────────────────────────

export function readPrincipal(headers) {
  const raw = headers['x-ms-client-principal']
  if (!raw) return null
  try {
    const p = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'))
    if (!p?.userDetails && !p?.claims) return null
    const claim = (...types) => p.claims?.find(c => types.includes(c.typ))?.val
    const email = (claim('preferred_username', 'email', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'upn') || p.userDetails || '').toLowerCase().trim()
    const naam = claim('name', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name') || null
    if (!email.includes('@')) return null
    // Alleen accounts van de eigen school (tenant) toelaten, als AZURE_TENANT_ID is ingesteld
    const tenant = (process.env.AZURE_TENANT_ID || '').toLowerCase()
    if (tenant) {
      const tid = String(claim('tid', 'http://schemas.microsoft.com/identity/claims/tenantid') ?? '').toLowerCase()
      if (tid !== tenant) return null
    }
    return { email, naam, provider: p.identityProvider }
  } catch { return null }
}

// ── Context opbouwen ──────────────────────────────────────────────────────

export async function buildContext(headers, { db } = {}) {
  db ||= await getDb()
  const token = headers['x-wp-token']
  if (token) {
    const t = verifyToken(token)
    if (!t) throw Object.assign(new Error('De code is verlopen. Log opnieuw in.'), { status: 401 })
    return codeContext(db, t)
  }
  const principal = readPrincipal(headers)
  if (!principal) return { db, anon: true }
  return userContext(db, principal)
}

async function codeContext(db, t) {
  const base = {
    db, anon: false, user: null, kind: t.k, school: t.s,
    role: t.k === 'display' ? 'display' : 'ouder',
    studentId: t.k === 'ouder' ? t.st : null,
    rechten: t.k === 'ouder' ? ['planner_bekijken', 'huiswerk_bekijken'] : ['planner_bekijken'],
    toegang: { alle: true, klassen: new Set(), ids: new Set() },
  }
  return finish(base)
}

async function userContext(db, principal) {
  // Gebruiker opzoeken of aanmaken op e-mailadres
  let P = params()
  let [user] = await selectRows(db, 'users', `SELECT * FROM ${db.q('users')} WHERE ${db.q('email')} = ${P.add(principal.email)}`, P)
  if (!user) {
    const id = newId()
    P = params()
    try {
      await db.query(`INSERT INTO ${db.q('users')} (${db.q('id')}, ${db.q('email')}, ${db.q('naam')}, ${db.q('laatst_ingelogd')}, ${db.q('created_at')}) VALUES (${P.add(id)}, ${P.add(principal.email)}, ${P.add(principal.naam)}, ${P.add(nowIso())}, ${P.add(nowIso())})`, P.values)
    } catch (e) { if (!db.isUniqueViolation(e)) throw e }
    P = params()
    ;[user] = await selectRows(db, 'users', `SELECT * FROM ${db.q('users')} WHERE ${db.q('email')} = ${P.add(principal.email)}`, P)
  } else {
    // Naam en laatste inlog bijwerken (hoogstens eens per 10 minuten)
    const oud = !user.laatst_ingelogd || Date.now() - new Date(user.laatst_ingelogd) > 600e3
    if (oud || (principal.naam && principal.naam !== user.naam)) {
      P = params()
      await db.query(`UPDATE ${db.q('users')} SET ${db.q('laatst_ingelogd')} = ${P.add(nowIso())}${principal.naam ? `, ${db.q('naam')} = ${P.add(principal.naam)}` : ''} WHERE ${db.q('id')} = ${P.add(user.id)}`, P.values)
      if (principal.naam) user.naam = principal.naam
    }
  }

  await bootstrapAdmin(db, user)

  P = params()
  const rollen = await selectRows(db, 'user_roles', `SELECT * FROM ${db.q('user_roles')} WHERE ${db.q('user_id')} = ${P.add(user.id)}`, P)
  rollen.sort((a, b) => ROL_VOLGORDE.indexOf(a.role) - ROL_VOLGORDE.indexOf(b.role))
  const rol = rollen[0] ?? null

  // Een leerling die nog niet gekoppeld is: koppelen op het e-mailadres van de leerling
  if (!rol) {
    P = params()
    const [stu] = await selectRows(db, 'students', `SELECT * FROM ${db.q('students')} WHERE LOWER(${db.q('email')}) = ${P.add(user.email)}`, P)
    if (stu && stu.school_id) {
      const id = newId()
      P = params()
      await db.query(`INSERT INTO ${db.q('user_roles')} (${db.q('id')}, ${db.q('user_id')}, ${db.q('school_id')}, ${db.q('role')}, ${db.q('student_id')}, ${db.q('created_at')}) VALUES (${P.add(id)}, ${P.add(user.id)}, ${P.add(stu.school_id)}, 'leerling', ${P.add(stu.id)}, ${P.add(nowIso())})`, P.values)
      P = params()
      await db.query(`UPDATE ${db.q('students')} SET ${db.q('user_id')} = ${P.add(user.id)} WHERE ${db.q('id')} = ${P.add(stu.id)} AND ${db.q('user_id')} IS NULL`, P.values)
      return userContext(db, principal)
    }
  }

  const ctx = {
    db, anon: false, user, kind: 'user', roles: rollen, roleRow: rol,
    role: rol?.role ?? null, school: rol?.school_id ?? null,
    studentId: rol?.student_id ?? null, rechten: [], functie: null,
    toegang: { alle: true, klassen: new Set(), ids: new Set() },
  }

  if (rol && (STAF.includes(rol.role) || rol.role === 'ouder')) {
    P = params()
    const where = rol.functie_id
      ? `${db.q('id')} = ${P.add(rol.functie_id)}`
      : `${db.q('school_id')} = ${P.add(rol.school_id)} AND ${db.q('sleutel')} = ${P.add(rol.role)}`
    const [f] = await selectRows(db, 'functies', `SELECT * FROM ${db.q('functies')} WHERE ${where}`, P)
    ctx.functie = f ?? null
    ctx.rechten = Array.isArray(f?.rechten) ? f.rechten : []
  }
  if (rol?.role === 'leerling' && !ctx.studentId) {
    P = params()
    const [stu] = await selectRows(db, 'students', `SELECT ${db.q('id')} FROM ${db.q('students')} WHERE ${db.q('user_id')} = ${P.add(user.id)}`, P)
    ctx.studentId = stu?.id ?? null
  }
  if (rol && STAF.includes(rol.role)) {
    const alle = ctx.rechten.includes('alle_leerlingen') || ctx.rechten.includes('leerlingen_beheren')
    if (!alle) {
      P = params()
      const rows = await selectRows(db, 'begeleider_toegang', `SELECT * FROM ${db.q('begeleider_toegang')} WHERE ${db.q('user_id')} = ${P.add(user.id)} AND ${db.q('school_id')} = ${P.add(rol.school_id)}`, P)
      ctx.toegang = {
        alle: false,
        klassen: new Set(rows.map(r => r.klass).filter(Boolean)),
        ids: new Set(rows.map(r => r.student_id).filter(Boolean)),
      }
    }
  }
  return finish(ctx)
}

function finish(ctx) {
  const role = ctx.role
  ctx.isAdmin = role === 'admin'
  ctx.isStaf = STAF.includes(role)
  ctx.isMedewerker = ctx.isAdmin || ctx.isStaf
  ctx.heeftRecht = (r) => ctx.isAdmin || (ctx.rechten ?? []).includes(r)
  // "grens": voor medewerkers en ouders telt het recht; voor beheerder en leerling niet
  ctx.mag = (r) => (ctx.isStaf || role === 'ouder') ? ctx.heeftRecht(r) : true
  ctx.naam = ctx.user?.naam || ctx.user?.email?.split('@')[0] || (role === 'display' ? 'Klasscherm' : 'Ouder')
  ctx.voornaam = String(ctx.naam).trim().split(/\s+/)[0]
  return ctx
}

// SQL-subquery met de leerlingen die deze gebruiker mag zien
export function zichtbareLeerlingenSql(ctx, P) {
  const db = ctx.db, q = db.q
  if (!ctx.school) return null
  const isLeerling = (ctx.role === 'leerling' || ctx.role === 'ouder')
  const school = isLeerling ? '' : `${q('school_id')} = ${P.add(ctx.school)}`
  if (ctx.isAdmin || ctx.role === 'display') return `SELECT ${q('id')} FROM ${q('students')} WHERE ${school}`
  if (ctx.isStaf) {
    if (ctx.toegang.alle) return `SELECT ${q('id')} FROM ${q('students')} WHERE ${school}`
    const me = P.add(ctx.user.id)
    return `SELECT ${q('id')} FROM ${q('students')} WHERE ${school} AND (` +
      `${q('klass')} IN (SELECT ${q('klass')} FROM ${q('begeleider_toegang')} WHERE ${q('user_id')} = ${me} AND ${q('klass')} IS NOT NULL)` +
      ` OR ${q('id')} IN (SELECT ${q('student_id')} FROM ${q('begeleider_toegang')} WHERE ${q('user_id')} = ${me} AND ${q('student_id')} IS NOT NULL))`
  }
  if ((ctx.role === 'leerling' || ctx.role === 'ouder') && ctx.studentId) {
    return `SELECT ${q('id')} FROM ${q('students')} WHERE ${q('id')} = ${P.add(ctx.studentId)}`
  }
  return null
}

// Mag deze gebruiker bij al deze leerlingen? (voor schrijven)
export async function checkLeerlingen(ctx, ids) {
  const uniek = [...new Set(ids.filter(Boolean))]
  if (!uniek.length) return
  const P = params()
  const sub = zichtbareLeerlingenSql(ctx, P)
  if (!sub) throw forbidden('Je hebt geen toegang tot deze leerling.')
  const db = ctx.db, q = db.q
  const r = await db.query(`SELECT COUNT(*) AS n FROM ${q('students')} WHERE ${q('id')} IN (${P.list(uniek)}) AND ${q('id')} IN (${sub})`, P.values)
  if (Number(r.rows[0].n) !== uniek.length) throw forbidden('Je hebt geen toegang tot deze leerling.')
}

// Eerste beheerder: wie in BOOTSTRAP_ADMIN_EMAILS staat, wordt beheerder van
// de (eerste) school zolang er nog geen beheerder is. Maakt zo nodig de school aan.
async function bootstrapAdmin(db, user) {
  const lijst = (process.env.BOOTSTRAP_ADMIN_EMAILS || '').toLowerCase().split(/[,;\s]+/).filter(Boolean)
  if (!lijst.includes(user.email)) return
  const q = db.q
  const r = await db.query(`SELECT COUNT(*) AS n FROM ${q('user_roles')} WHERE ${q('role')} = 'admin'`)
  if (Number(r.rows[0].n) > 0) return
  let [org] = (await db.query(`SELECT ${q('id')} FROM ${q('organizations')}`)).rows
  let orgId = org?.id ? String(org.id).toLowerCase() : null
  if (!orgId) orgId = await maakSchool(db, process.env.SCHOOL_NAAM || 'Mijn school')
  const P = params()
  await db.query(`INSERT INTO ${q('user_roles')} (${q('id')}, ${q('user_id')}, ${q('school_id')}, ${q('role')}, ${q('created_at')}) VALUES (${P.add(newId())}, ${P.add(user.id)}, ${P.add(orgId)}, 'admin', ${P.add(nowIso())})`, P.values)
}

export async function maakSchool(db, naam) {
  const q = db.q
  const id = newId()
  let P = params()
  await db.query(`INSERT INTO ${q('organizations')} (${q('id')}, ${q('name')}, ${q('custom_period_label')}, ${q('created_at')}) VALUES (${P.add(id)}, ${P.add(naam)}, 'Aangepast', ${P.add(nowIso())})`, P.values)
  for (const [sleutel, fnaam, basis, rechten, volgorde] of STANDAARD_FUNCTIES) {
    P = params()
    await db.query(`INSERT INTO ${q('functies')} (${q('id')}, ${q('school_id')}, ${q('sleutel')}, ${q('naam')}, ${q('basis_rol')}, ${q('rechten')}, ${q('volgorde')}, ${q('created_at')}) VALUES (${P.add(newId())}, ${P.add(id)}, ${P.add(sleutel)}, ${P.add(fnaam)}, ${P.add(basis)}, ${P.add(JSON.stringify(rechten))}, ${P.add(volgorde)}, ${P.add(nowIso())})`, P.values)
  }
  P = params()
  await db.query(`INSERT INTO ${q('toetslokaal')} (${q('school_id')}, ${q('plekken')}, ${q('updated_at')}) VALUES (${P.add(id)}, 10, ${P.add(nowIso())})`, P.values)
  return id
}
