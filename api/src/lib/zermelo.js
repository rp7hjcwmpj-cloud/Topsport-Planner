// Zermelo-koppeling (uit de weekplanning-app), nu op de server: het token
// verlaat de server niet en er is geen CORS-probleem meer.
//
// POST /api/zermelo { action }
//   instellen   { portal, token?, actief }      token mag ook een koppelcode (12 cijfers) zijn
//   test                                         → { ok, naam }
//   medewerkers                                  → [{ code, naam }]
//   vernieuwen                                   → rooster van de gekozen docenten ophalen (4 weken)
// Daarnaast een timer (zie functions/index.js) die elk uur vernieuwt.
import { params, selectRows, newId, nowIso, badRequest, forbidden, convertIn } from './db.js'

// Lesuren (gelijk aan src/lib/slots.js)
const LESUREN = [
  ['u1', '8:25', '8:55'], ['u2', '8:55', '9:40'], ['u3', '9:40', '10:25'], ['u4', '10:25', '11:10'],
  ['u5', '11:30', '12:15'], ['u6', '12:15', '13:00'], ['u7', '13:30', '14:15'], ['u8', '14:15', '15:00'],
  ['u9', '15:00', '15:45'], ['u10', '15:45', '16:30'],
].map(([id, a, b]) => ({ id, a: min(a), b: min(b) }))
function min(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m }

function basis(portal) {
  let p = String(portal ?? '').trim()
  if (!p) return ''
  if (!/^https?:\/\//i.test(p)) p = `https://${p}`
  try {
    let host = new URL(p).hostname
    if (!host.includes('.')) host += '.zportal.nl'
    if (!/^[a-z0-9.-]+$/i.test(host)) return ''
    return `https://${host}/api/v3`
  } catch { return '' }
}

async function zget(cfg, path, query = {}) {
  const b = basis(cfg.portal)
  if (!b || !cfg.token) throw badRequest('Vul eerst het portaaladres en het token in.')
  const qs = new URLSearchParams({ ...query, access_token: cfg.token })
  let r
  try { r = await fetch(`${b}${path}?${qs}`) } catch { throw badRequest('Zermelo is niet bereikbaar. Controleer het portaaladres.') }
  if (r.status === 401) throw badRequest('Het token is ongeldig of verlopen.')
  if (r.status === 403) throw badRequest('Dit token heeft geen rechten voor deze gegevens.')
  if (!r.ok) throw badRequest(`Zermelo gaf foutcode ${r.status}.`)
  const j = await r.json()
  return j.response?.data ?? []
}

async function wisselKoppelcode(portal, code) {
  const b = basis(portal)
  const r = await fetch(`${b}/oauth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=authorization_code&code=${encodeURIComponent(code.replace(/\s/g, ''))}`,
  })
  if ([400, 401, 404].includes(r.status)) throw badRequest('De koppelcode is ongeldig, verlopen of al gebruikt. Maak in Zermelo een nieuwe aan en gebruik die direct.')
  if (!r.ok) throw badRequest(`Zermelo gaf foutcode ${r.status} bij het omwisselen van de koppelcode.`)
  const tok = (await r.json().catch(() => ({}))).access_token
  if (!tok) throw badRequest('Zermelo gaf geen token terug.')
  return tok
}

async function laadCfg(db, school) {
  const q = db.q, P = params()
  const [row] = (await db.query(`SELECT * FROM ${q('zermelo_instellingen')} WHERE ${q('school_id')} = ${P.add(school)}`, P.values)).rows
  if (!row) return null
  const P2 = params()   // eigen parameters: SQLite weigert ongebruikte parameters
  const [cfg] = await selectRows(db, 'zermelo_instellingen', `SELECT * FROM ${q('zermelo_instellingen')} WHERE ${q('school_id')} = ${P2.add(school)}`, P2)
  return { ...cfg, token: row.token ?? process.env.ZERMELO_TOKEN ?? null }
}

async function bewaarCfg(db, school, velden) {
  const q = db.q
  const bestaat = await laadCfg(db, school)
  const vals = { ...velden, updated_at: nowIso() }
  const conv = (k, v) => {
    if (k === 'token') return v
    const types = { actief: 'bool', portal: 'text', docenten: 'json', vak_map: 'json', klas_map: 'json', laatst_bijgewerkt: 'ts', updated_at: 'ts' }
    return convertIn(types[k], v, db.dialect)
  }
  const P = params()
  if (bestaat) {
    const sets = Object.entries(vals).map(([k, v]) => `${q(k)} = ${P.add(conv(k, v))}`).join(', ')
    await db.query(`UPDATE ${q('zermelo_instellingen')} SET ${sets} WHERE ${q('school_id')} = ${P.add(school)}`, P.values)
  } else {
    const alle = { school_id: school, actief: false, docenten: [], vak_map: {}, klas_map: {}, ...vals }
    const keys = Object.keys(alle)
    await db.query(`INSERT INTO ${q('zermelo_instellingen')} (${keys.map(q).join(', ')}) VALUES (${keys.map(k => P.add(k === 'school_id' ? k && alle[k] : conv(k, alle[k]))).join(', ')})`, P.values)
  }
}

// Maandag van deze week (lokale tijd Amsterdam, als kale datum)
function maandag(d = new Date()) {
  const ds = d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' })
  const x = new Date(`${ds}T12:00:00Z`)
  const dow = (x.getUTCDay() + 6) % 7
  x.setUTCDate(x.getUTCDate() - dow)
  return x.toISOString().slice(0, 10)
}

// Klok (minuten) en datum in Amsterdam voor een Unix-tijd
function amsterdam(sec) {
  const d = new Date(sec * 1000)
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value]))
  return { datum: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute) }
}

export async function vernieuwRooster(db, school) {
  const cfg = await laadCfg(db, school)
  if (!cfg?.token || !cfg.portal) throw badRequest('Vul eerst het portaaladres en het token in.')
  if (!cfg.docenten?.length) throw badRequest('Kies eerst een of meer docenten.')
  const start = maandag()
  const startSec = Math.floor(new Date(`${start}T00:00:00+01:00`).getTime() / 1000)
  const eindSec = startSec + 28 * 86400
  const nieuw = [], gezien = new Set()
  for (const doc of cfg.docenten) {
    const data = await zget(cfg, '/appointments', {
      user: doc.code, start: startSec, end: eindSec, valid: 'true',
      fields: 'start,end,subjects,groups,locations,teachers,cancelled,type',
    })
    for (const ap of data) {
      if (ap.type && !['lesson', 'exam', 'activity'].includes(ap.type)) continue
      const van = amsterdam(ap.start), tot = amsterdam(ap.end)
      const dow = (new Date(`${van.datum}T12:00:00Z`).getUTCDay() + 6) % 7
      if (dow > 4) continue
      const vak = (ap.subjects ?? []).join('/'), groepen = (ap.groups ?? []).join(',')
      for (const sl of LESUREN) {
        if (Math.min(tot.min, sl.b) - Math.max(van.min, sl.a) < 10) continue   // minstens 10 minuten in dit lesuur
        const uniek = [van.datum, sl.id, doc.code, vak, groepen].join('|')
        if (gezien.has(uniek)) continue
        gezien.add(uniek)
        nieuw.push({ datum: van.datum, slot_id: sl.id, docent: doc.code, vak, groepen, lokaal: (ap.locations ?? []).join(', '), vervallen: !!ap.cancelled })
      }
    }
  }
  const q = db.q
  await db.tx(async (tdb) => {
    // Opgehaalde weken vervangen; meer dan 2 weken oud opruimen
    const grens = new Date(`${start}T12:00:00Z`); grens.setUTCDate(grens.getUTCDate() - 14)
    let P = params()
    await tdb.query(`DELETE FROM ${q('zermelo_lessen')} WHERE ${q('school_id')} = ${P.add(school)} AND (${q('datum')} >= ${P.add(start)} OR ${q('datum')} < ${P.add(grens.toISOString().slice(0, 10))})`, P.values)
    for (const l of nieuw) {
      P = params()
      await tdb.query(`INSERT INTO ${q('zermelo_lessen')} (${['id', 'school_id', 'datum', 'slot_id', 'docent', 'vak', 'groepen', 'lokaal', 'vervallen'].map(q).join(', ')})
        VALUES (${P.list([newId(), school, l.datum, l.slot_id, l.docent, l.vak, l.groepen, l.lokaal, tdb.dialect === 'sqlite' ? (l.vervallen ? 1 : 0) : l.vervallen])})`, P.values)
    }
  })
  await bewaarCfg(db, school, { laatst_bijgewerkt: nowIso() })
  return { aantal: nieuw.length, docenten: cfg.docenten.length }
}

export async function handleZermelo(ctx, body) {
  if (ctx.anon || !ctx.user) throw Object.assign(new Error('Niet ingelogd'), { status: 401 })
  const db = ctx.db
  const action = String(body?.action ?? '')
  if (action === 'vernieuwen') {
    if (!ctx.isMedewerker) throw forbidden()
    return vernieuwRooster(db, ctx.school)
  }
  if (!ctx.heeftRecht('instellingen')) throw forbidden()
  if (action === 'instellen') {
    const velden = {}
    if ('portal' in body) velden.portal = String(body.portal ?? '').trim().slice(0, 100)
    if ('actief' in body) velden.actief = !!body.actief
    if ('docenten' in body) velden.docenten = (Array.isArray(body.docenten) ? body.docenten : []).slice(0, 100).map(d => ({ code: String(d.code).slice(0, 20), naam: String(d.naam ?? '').slice(0, 120), email: String(d.email ?? '').trim().toLowerCase().slice(0, 320) }))
    if ('vak_map' in body) velden.vak_map = body.vak_map ?? {}
    if ('klas_map' in body) velden.klas_map = body.klas_map ?? {}
    if (body.token) {
      let tok = String(body.token).trim()
      if (/^\d[\d\s]{9,}$/.test(tok)) {
        const portal = velden.portal ?? (await laadCfg(db, ctx.school))?.portal
        tok = await wisselKoppelcode(portal, tok)
      }
      velden.token = tok
    }
    await bewaarCfg(db, ctx.school, velden)
    const cfg = await laadCfg(db, ctx.school)
    return { ok: true, tokenIngesteld: !!cfg?.token }
  }
  if (action === 'test') {
    const cfg = await laadCfg(db, ctx.school)
    const me = (await zget(cfg ?? {}, '/users/~me', { fields: 'code,firstName,prefix,lastName' }))[0]
    return { ok: true, naam: [me?.firstName, me?.prefix, me?.lastName].filter(Boolean).join(' ') || me?.code || 'gebruiker' }
  }
  if (action === 'medewerkers') {
    const cfg = await laadCfg(db, ctx.school)
    const lijst = await zget(cfg ?? {}, '/users', { isEmployee: 'true', archived: 'false', fields: 'code,firstName,prefix,lastName,email' })
    return lijst.map(u => ({ code: u.code, naam: [u.firstName, u.prefix, u.lastName].filter(Boolean).join(' '), email: String(u.email ?? '').toLowerCase() }))
  }
  if (action === 'status') {
    const cfg = await laadCfg(db, ctx.school)
    return { tokenIngesteld: !!cfg?.token }
  }
  throw badRequest('Onbekende actie.')
}

// Voor de timer: alle scholen met een actieve koppeling, hoogstens eens per uur
export async function vernieuwAlles(db) {
  const q = db.q
  const rows = (await db.query(`SELECT ${q('school_id')} AS s, ${q('laatst_bijgewerkt')} AS l FROM ${q('zermelo_instellingen')} WHERE ${q('actief')} = 1`)).rows
  for (const r of rows) {
    if (r.l && Date.now() - new Date(r.l) < 55 * 60e3) continue
    try { await vernieuwRooster(db, String(r.s).toLowerCase()) } catch (e) { console.error('Zermelo vernieuwen mislukt:', e.message) }
  }
}

// ── Lessen per leerling (voor de planner) ─────────────────────────────────

// Veelgebruikte Zermelo-vakcodes → vakken in de app (aan te vullen met vak_map)
const ZRM_AUTO = { ne: 'NE', netl: 'NE', ned: 'NE', en: 'EN', entl: 'EN', eng: 'EN', du: 'DU', dutl: 'DU', fa: 'FA', fatl: 'FA',
  ec: 'EC', econ: 'EC', bec: 'BEC', beco: 'BEC', mo: 'BEC', bi: 'BI', biol: 'BI', na: 'NA', nat: 'NA', sk: 'SK', schk: 'SK',
  gs: 'GS', ges: 'GS', gesch: 'GS', ak: 'AK', wa: 'WiA', wisa: 'WiA', wia: 'WiA', wb: 'WiB', wisb: 'WiB', wib: 'WiB' }
const zNorm = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const vNorm = (v) => String(v ?? '').toLowerCase().replace(/[\s/\-.]/g, '')

function zrmVak(cfg, code) {
  const m = cfg.vak_map?.[code]
  if (m) return m
  return ZRM_AUTO[zNorm(code)] || String(code ?? '').toUpperCase()
}
function klasPatronen(cfg, klas) {
  const eigen = String(cfg.klas_map?.[klas] ?? '').split(',').map(zNorm).filter(Boolean)
  if (eigen.length) return eigen
  const k = zNorm(klas)
  if (!k) return []
  const m = k.match(/^([a-z]+)(\d+)$/)
  return m ? [k, m[2] + m[1]] : [k]    // H5 → h5 en 5h
}

// → [{ date, slot_id, vak, docent, lokaal, vervallen }] voor deze leerling
export async function zermeloVoorLeerling(ctx, { p_student, p_van, p_tot }) {
  const { checkLeerlingen } = await import('./auth.js')
  const mag = await checkLeerlingen(ctx, [p_student]).then(() => true, () => false)
  if (!mag) return []
  const db = ctx.db, q = db.q
  const cfg = await laadCfg(db, ctx.school)
  if (!cfg?.actief) return []
  let P = params()
  const [stu] = await selectRows(db, 'students', `SELECT * FROM ${q('students')} WHERE ${q('id')} = ${P.add(p_student)}`, P)
  if (!stu) return []
  const vakken = [...new Set([...(Array.isArray(stu.vakken) ? stu.vakken : []), ...Object.values(stu.vakken_per_periode ?? {}).flat()])]
  const pats = klasPatronen(cfg, stu.klass ?? '')
  if (!pats.length) return []
  const naamVan = docentNamen(cfg)
  P = params()
  const lessen = await selectRows(db, 'zermelo_lessen', `SELECT * FROM ${q('zermelo_lessen')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND ${q('datum')} >= ${P.add(p_van)} AND ${q('datum')} <= ${P.add(p_tot)}`, P)
  const out = []
  for (const l of lessen) {
    // Alleen lessen aan de eigen klas (H5 → groepen met h5 of 5h)
    const groepOk = String(l.groepen ?? '').split(',').some(g => { const n = zNorm(g); return pats.some(p => n.includes(p)) })
    if (!groepOk) continue
    // Heeft de leerling vakken ingesteld, dan alleen die vakken
    let vak = String(l.vak ?? '').split('/').map(c => zrmVak(cfg, c)).join('/')
    if (vakken.length) {
      vak = String(l.vak ?? '').split('/').map(c => vakken.find(v => vNorm(v) === vNorm(zrmVak(cfg, c)))).find(Boolean)
      if (!vak) continue
    }
    out.push({ date: l.datum, slot_id: l.slot_id, vak, docent: naamVan(l.docent), klassen: l.groepen, lokaal: l.lokaal, vervallen: l.vervallen })
  }
  return out
}

// ── Docenten (dashboard) en eigen rooster (pagina Beschikbaarheid) ────────

function docentNamen(cfg) {
  const m = new Map((cfg?.docenten ?? []).map(d => [String(d.code).toLowerCase(), d.naam || d.code]))
  return (code) => m.get(String(code ?? '').toLowerCase()) || code
}
const lesRegel = (cfg, l, naamVan) => ({
  date: l.datum, slot_id: l.slot_id, docent: naamVan(l.docent), code: l.docent,
  vak: String(l.vak ?? '').split('/').map(c => zrmVak(cfg, c)).join('/'),
  klassen: l.groepen, lokaal: l.lokaal, vervallen: l.vervallen,
})

// Lessen van de gekozen docenten op één dag → [{ slot_id, docent, vak, klassen, lokaal, vervallen }]
export async function zermeloDocentenOpDag(ctx, { p_datum }) {
  if (!ctx.isMedewerker) throw forbidden()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p_datum ?? ''))) throw badRequest('Ongeldige datum.')
  const db = ctx.db, q = db.q
  const cfg = await laadCfg(db, ctx.school)
  if (!cfg?.actief) return []
  const P = params()
  const lessen = await selectRows(db, 'zermelo_lessen', `SELECT * FROM ${q('zermelo_lessen')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND ${q('datum')} = ${P.add(p_datum)}`, P)
  const naamVan = docentNamen(cfg)
  return lessen.map(l => lesRegel(cfg, l, naamVan))
    .sort((a, b) => a.slot_id.localeCompare(b.slot_id, 'nl', { numeric: true }) || a.docent.localeCompare(b.docent, 'nl'))
}

// Het eigen Zermelo-rooster van de ingelogde docent (gekoppeld op e-mailadres)
// → { gekoppeld, actief, naam, laatst_bijgewerkt, lessen: [{ date, slot_id, vak, klassen, lokaal, vervallen }] }
export async function zermeloEigenRooster(ctx, { p_van, p_tot }) {
  if (!ctx.isMedewerker) throw forbidden()
  const datum = /^\d{4}-\d{2}-\d{2}$/
  if (!datum.test(String(p_van ?? '')) || !datum.test(String(p_tot ?? ''))) throw badRequest('Ongeldige datum.')
  const db = ctx.db, q = db.q
  const cfg = await laadCfg(db, ctx.school)
  const email = String(ctx.user.email ?? '').toLowerCase()
  const doc = (cfg?.docenten ?? []).find(d => d.email && d.email === email)
  const basisAntwoord = { gekoppeld: !!doc, actief: !!cfg?.actief, naam: doc?.naam ?? null, laatst_bijgewerkt: cfg?.laatst_bijgewerkt ?? null, lessen: [] }
  if (!doc || !cfg?.actief) return basisAntwoord
  const P = params()
  const lessen = await selectRows(db, 'zermelo_lessen', `SELECT * FROM ${q('zermelo_lessen')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND LOWER(${q('docent')}) = ${P.add(String(doc.code).toLowerCase())} AND ${q('datum')} >= ${P.add(p_van)} AND ${q('datum')} <= ${P.add(p_tot)}`, P)
  const naamVan = docentNamen(cfg)
  return { ...basisAntwoord, lessen: lessen.map(l => lesRegel(cfg, l, naamVan)) }
}
