// Rollen toekennen en intrekken, codes voor ouders en het klasscherm, en
// /api/me (wie ben ik, met welke rol en rechten).
import { createHmac, randomBytes } from 'node:crypto'
import { params, selectRows, newId, nowIso, badRequest, forbidden } from './db.js'
import { hashCode, checkCode, signToken, RECHTEN } from './auth.js'
import { deleteCascade } from './data.js'

const GELDIG = ['admin', 'coordinator', 'coach', 'docent', 'leerling', 'ouder']

async function one(db, table, sql, P) {
  return (await selectRows(db, table, sql, P))[0] ?? null
}

// ── /api/me ───────────────────────────────────────────────────────────────

export async function handleMe(ctx) {
  if (ctx.anon) return { user: null }
  if (!ctx.user) {
    // Ingelogd met een code (klasscherm of ouder)
    return {
      user: null, kind: ctx.kind, role: ctx.role, school_id: ctx.school, student_id: ctx.studentId,
      rechten: ctx.rechten,
    }
  }
  return {
    kind: 'user',
    user: { id: ctx.user.id, email: ctx.user.email, naam: ctx.user.naam, wijzigingen_gezien: ctx.user.wijzigingen_gezien },
    roles: (ctx.roles ?? []).map(r => ({ ...r, product: 'plan_it' })),
    role: ctx.role,
    school_id: ctx.school,
    student_id: ctx.studentId,
    functie: ctx.functie ? { id: ctx.functie.id, naam: ctx.functie.naam, rechten: ctx.functie.rechten } : null,
    rechten: ctx.isAdmin ? RECHTEN : ctx.rechten,
  }
}

// ── /api/beheer ───────────────────────────────────────────────────────────

export async function handleBeheer(ctx, body) {
  if (ctx.anon || !ctx.user) throw Object.assign(new Error('Niet ingelogd'), { status: 401 })
  const action = String(body?.action ?? '')
  switch (action) {
    case 'invite': return invite(ctx, body)
    case 'remove': return remove(ctx, body)
    case 'ouder_code': return ouderCode(ctx, body)
    case 'display_code': return displayCode(ctx, body)
    case 'school_naam': return schoolNaam(ctx, body)
    default: throw badRequest('Onbekende actie.')
  }
}

// Mag de aanroeper deze rol toekennen of intrekken?
function magRol(ctx, role) {
  if (ctx.isAdmin) return GELDIG.includes(role)
  if (['leerling', 'ouder'].includes(role)) return ctx.heeftRecht('leerlingen_beheren')
  return false
}

async function invite(ctx, body) {
  const db = ctx.db, q = db.q
  let role = String(body.role ?? '')
  let functieId = body.functieId ? String(body.functieId).toLowerCase() : null
  const email = String(body.email ?? '').trim().toLowerCase()
  const naam = body.naam ? String(body.naam).trim().slice(0, 120) : ''
  const subject = body.subject ? String(body.subject).trim().slice(0, 80) : null
  let studentId = body.studentId ? String(body.studentId).toLowerCase() : null

  // De functie bepaalt de technische rol (basisrol)
  if (['coordinator', 'coach', 'docent', 'ouder'].includes(role) || functieId) {
    const P = params()
    const f = await one(db, 'functies', `SELECT * FROM ${q('functies')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND ${functieId ? `${q('id')} = ${P.add(functieId)}` : `${q('sleutel')} = ${P.add(role)}`}`, P)
    if (functieId && !f) throw badRequest('Deze functie bestaat niet bij deze school.')
    if (f) { functieId = f.id; role = f.basis_rol }
  }
  if (!GELDIG.includes(role)) throw badRequest('Ongeldige rol.')
  if (!email.includes('@')) throw badRequest('Vul een geldig e-mailadres in.')
  if (!magRol(ctx, role)) throw forbidden('Je mag deze rol niet toekennen.')
  const leerlingRol = role === 'leerling'
  if (leerlingRol && !naam && !studentId) throw badRequest('Vul de naam in.')

  return db.tx(async (tdb) => {
    // Gebruiker op e-mailadres; bestaat hij nog niet, dan staat hij klaar voor de eerste Microsoft-inlog
    let P = params()
    let user = await one(tdb, 'users', `SELECT * FROM ${q('users')} WHERE ${q('email')} = ${P.add(email)}`, P)
    const bestaand = !!user?.laatst_ingelogd
    if (!user) {
      user = { id: newId(), email }
      P = params()
      await tdb.query(`INSERT INTO ${q('users')} (${q('id')}, ${q('email')}, ${q('naam')}, ${q('created_at')}) VALUES (${P.add(user.id)}, ${P.add(email)}, ${P.add(naam || null)}, ${P.add(nowIso())})`, P.values)
    }
    // Eén persoon hoort bij één school
    P = params()
    const elders = await one(tdb, 'user_roles', `SELECT * FROM ${q('user_roles')} WHERE ${q('user_id')} = ${P.add(user.id)} AND ${q('school_id')} <> ${P.add(ctx.school)}`, P)
    if (elders) throw Object.assign(new Error('Dit e-mailadres hoort al bij een andere school.'), { status: 409 })

    if (leerlingRol && studentId) {
      P = params()
      const st = await one(tdb, 'students', `SELECT * FROM ${q('students')} WHERE ${q('id')} = ${P.add(studentId)} AND ${q('school_id')} = ${P.add(ctx.school)}`, P)
      if (!st) throw badRequest('Leerling niet gevonden bij deze school.')
      if (st.user_id && st.user_id !== user.id) throw Object.assign(new Error('Deze leerling heeft al een ander account.'), { status: 409 })
    }
    if (leerlingRol && !studentId) {
      P = params()
      const st = await one(tdb, 'students', `SELECT * FROM ${q('students')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND LOWER(${q('email')}) = ${P.add(email)}`, P)
      if (st) studentId = st.id
      else {
        studentId = newId()
        P = params()
        await tdb.query(`INSERT INTO ${q('students')} (${q('id')}, ${q('school_id')}, ${q('name')}, ${q('email')}, ${q('user_id')}, ${q('pws_active')}, ${q('period_structure')}, ${q('vakken')}, ${q('vakken_per_periode')}, ${q('created_at')})
          VALUES (${P.add(studentId)}, ${P.add(ctx.school)}, ${P.add(naam)}, ${P.add(email)}, ${P.add(user.id)}, ${P.add(tdb.dialect === 'sqlite' ? 1 : true)}, 'regulier', '[]', '{}', ${P.add(nowIso())})`, P.values)
      }
    }
    if (role === 'ouder' && studentId) {
      P = params()
      const st = await one(tdb, 'students', `SELECT ${q('id')} FROM ${q('students')} WHERE ${q('id')} = ${P.add(studentId)} AND ${q('school_id')} = ${P.add(ctx.school)}`, P)
      if (!st) throw badRequest('Leerling niet gevonden bij deze school.')
    }
    if (leerlingRol && studentId) {
      P = params()
      await tdb.query(`UPDATE ${q('students')} SET ${q('user_id')} = ${P.add(user.id)}, ${q('email')} = COALESCE(${q('email')}, ${P.add(email)}) WHERE ${q('id')} = ${P.add(studentId)} AND (${q('user_id')} IS NULL OR ${q('user_id')} = ${P.add(user.id)})`, P.values)
    }

    // Eén rol per persoon: een bestaande rol wordt vervangen
    P = params()
    const oud = await one(tdb, 'user_roles', `SELECT * FROM ${q('user_roles')} WHERE ${q('user_id')} = ${P.add(user.id)} AND ${q('school_id')} = ${P.add(ctx.school)}`, P)
    if (oud && !magRol(ctx, oud.role)) throw forbidden('Deze persoon heeft al een rol die je niet mag wijzigen.')
    // Een beheerder kan zichzelf geen andere rol geven (dan sluit hij zichzelf buiten)
    if (oud && oud.role === 'admin' && role !== 'admin' && user.id === ctx.user.id) throw badRequest('Je kunt je eigen beheerdersrol niet vervangen door een andere functie.')
    let rolId
    if (oud) {
      rolId = oud.id
      P = params()
      await tdb.query(`UPDATE ${q('user_roles')} SET ${q('role')} = ${P.add(role)}, ${q('student_id')} = ${P.add(studentId)}, ${q('subject')} = ${P.add(subject)}, ${q('functie_id')} = ${P.add(functieId)} WHERE ${q('id')} = ${P.add(rolId)}`, P.values)
    } else {
      rolId = newId()
      P = params()
      await tdb.query(`INSERT INTO ${q('user_roles')} (${q('id')}, ${q('user_id')}, ${q('school_id')}, ${q('role')}, ${q('subject')}, ${q('student_id')}, ${q('functie_id')}, ${q('created_at')})
        VALUES (${P.add(rolId)}, ${P.add(user.id)}, ${P.add(ctx.school)}, ${P.add(role)}, ${P.add(subject)}, ${P.add(studentId)}, ${P.add(functieId)}, ${P.add(nowIso())})`, P.values)
    }
    // Met Microsoft hoeft niemand een uitnodigingsmail: de eerste inlog met dit adres koppelt meteen
    return { success: true, userRoleId: rolId, uitgenodigd: false, bestaandAccount: bestaand }
  })
}

async function remove(ctx, body) {
  const db = ctx.db, q = db.q
  const id = String(body.userRoleId ?? '').toLowerCase()
  let P = params()
  const rij = await one(db, 'user_roles', `SELECT * FROM ${q('user_roles')} WHERE ${q('id')} = ${P.add(id)} AND ${q('school_id')} = ${P.add(ctx.school)}`, P)
  if (!rij) throw Object.assign(new Error('Rol niet gevonden.'), { status: 404 })
  if (!magRol(ctx, rij.role)) throw forbidden('Je mag deze rol niet intrekken.')
  if (rij.user_id === ctx.user.id && rij.role === 'admin') throw badRequest('Je kunt je eigen beheerdersrol niet intrekken.')
  await db.tx(async (tdb) => {
    await deleteCascade(tdb, 'user_roles', [rij])
    if (rij.role === 'leerling' && rij.student_id) {
      P = params()
      await tdb.query(`UPDATE ${q('students')} SET ${q('user_id')} = NULL WHERE ${q('id')} = ${P.add(rij.student_id)} AND ${q('user_id')} = ${P.add(rij.user_id)}`, P.values)
    }
  })
  return { success: true }
}

// Ouders kijken mee met een code per leerling. De code wordt eenmalig getoond;
// bewaard wordt alleen een HMAC (met CODE_TOKEN_SECRET).
export function ouderCodeHash(code) {
  return createHmac('sha256', process.env.CODE_TOKEN_SECRET || '').update(`ouder:${String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')}`).digest('base64url')
}

async function ouderCode(ctx, body) {
  if (!ctx.heeftRecht('leerlingen_beheren')) throw forbidden()
  const db = ctx.db, q = db.q
  const sid = String(body.studentId ?? '').toLowerCase()
  const wissen = body.wissen === true
  const tekens = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(12)
  const ruw = Array.from(bytes, b => tekens[b % tekens.length]).join('')
  const code = `${ruw.slice(0, 4)}-${ruw.slice(4, 8)}-${ruw.slice(8, 12)}`
  const P = params()
  const r = await db.query(`UPDATE ${q('students')} SET ${q('ouder_code_hash')} = ${P.add(wissen ? null : ouderCodeHash(code))} WHERE ${q('id')} = ${P.add(sid)} AND ${q('school_id')} = ${P.add(ctx.school)}`, P.values)
  if (!r.rowsAffected) throw badRequest('Leerling niet gevonden.')
  return { success: true, code: wissen ? null : code }
}

async function displayCode(ctx, body) {
  if (!ctx.isAdmin && !ctx.heeftRecht('instellingen')) throw forbidden()
  const code = body.code == null ? null : String(body.code)
  if (code !== null && code.length < 6) throw badRequest('Kies een code van minstens 6 tekens.')
  const db = ctx.db, q = db.q, P = params()
  await db.query(`UPDATE ${q('organizations')} SET ${q('display_code_hash')} = ${P.add(code ? hashCode(code) : null)} WHERE ${q('id')} = ${P.add(ctx.school)}`, P.values)
  return { success: true, actief: !!code }
}

async function schoolNaam(ctx) {
  // Status van de codes voor het instellingenscherm (zonder de codes zelf)
  const db = ctx.db, q = db.q, P = params()
  const [o] = (await db.query(`SELECT ${q('display_code_hash')} AS h FROM ${q('organizations')} WHERE ${q('id')} = ${P.add(ctx.school)}`, P.values)).rows
  return { displayCodeActief: !!o?.h }
}

// ── /api/code-login ───────────────────────────────────────────────────────

const pogingen = new Map()   // eenvoudige rem tegen raden: ip → [tijden]

export async function handleCodeLogin(db, body, ip = '') {
  const nu = Date.now()
  const lijst = (pogingen.get(ip) ?? []).filter(t => nu - t < 15 * 60e3)
  if (lijst.length >= 20) throw Object.assign(new Error('Te veel pogingen. Probeer het over een kwartier opnieuw.'), { status: 429 })
  lijst.push(nu); pogingen.set(ip, lijst)

  const soort = String(body?.soort ?? '')
  const code = String(body?.code ?? '').trim()
  if (!code) throw badRequest('Vul de code in.')
  const q = db.q
  if (soort === 'display') {
    const orgs = (await db.query(`SELECT ${q('id')} AS id, ${q('display_code_hash')} AS h FROM ${q('organizations')} WHERE ${q('display_code_hash')} IS NOT NULL`)).rows
    const org = orgs.find(o => checkCode(code, o.h))
    if (!org) throw Object.assign(new Error('Onjuiste code.'), { status: 401 })
    return { token: signToken({ k: 'display', s: String(org.id).toLowerCase() }, 24 * 30) }
  }
  if (soort === 'ouder') {
    const P = params()
    const [st] = (await db.query(`SELECT ${q('id')} AS id, ${q('school_id')} AS s FROM ${q('students')} WHERE ${q('ouder_code_hash')} = ${P.add(ouderCodeHash(code))}`, P.values)).rows
    if (!st) throw Object.assign(new Error('Onjuiste code.'), { status: 401 })
    return { token: signToken({ k: 'ouder', s: String(st.s).toLowerCase(), st: String(st.id).toLowerCase() }, 24 * 14) }
  }
  throw badRequest('Onbekende soort.')
}
