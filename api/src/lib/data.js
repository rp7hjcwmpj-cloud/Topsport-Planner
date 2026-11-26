// Generieke data-API: POST /api/db met een query van de frontend (zie
// src/lib/db.js in de frontend, die dezelfde vorm heeft als supabase-js).
//
// { table, op: select|insert|update|upsert|delete, select, filters, order,
//   limit, offset, single: 'one'|'maybe', values, onConflict, ignoreDuplicates,
//   returning, count }
//
// Elke query gaat door de toegangsregels in policies.js.
import { TABLES, pkOf } from './schema.js'
import { POLICIES, policyFor } from './policies.js'
import { checkLeerlingen } from './auth.js'
import { bewaakAfgesloten } from './schooljaren.js'
import { params, fromDb, convertIn, badRequest, forbidden, newId, nowIso } from './db.js'

const MAX_ROWS = 5000

function colDef(table, col) {
  const c = TABLES[table].cols[col]
  if (!c || c.hidden) throw badRequest(`Onbekende kolom ${table}.${col}`)
  return c
}

// ── select-spec: "id, name, students(name, klass)" ─────────────────────────

function splitTop(s) {
  const out = []; let depth = 0, cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

export function parseSelect(table, spec) {
  const visible = Object.entries(TABLES[table].cols).filter(([, c]) => !c.hidden && c.type !== 'bin').map(([k]) => k)
  if (!spec || spec.trim() === '*') return { cols: visible, embeds: [] }
  const cols = new Set(), embeds = []
  for (const part of splitTop(spec)) {
    const m = part.match(/^([a-z_]+)(!inner)?\s*\((.*)\)$/s)
    if (m) {
      const [, name, inner, sub] = m
      const fk = TABLES[table].embeds?.[name]
      if (!fk || !TABLES[name]) throw badRequest(`Onbekende koppeling ${table} → ${name}`)
      embeds.push({ name, fk, inner: !!inner, spec: parseSelect(name, sub) })
      cols.add(fk)
      continue
    }
    if (part === '*') { visible.forEach(c => cols.add(c)); continue }
    colDef(table, part)
    cols.add(part)
  }
  return { cols: [...cols], embeds }
}

// ── WHERE uit filters ──────────────────────────────────────────────────────

function filterSql(db, table, f, P) {
  const [col, op, val] = f
  if (op === 'not') {
    return `NOT (${filterSql(db, table, [col, val.op, val.value], P)})`
  }
  const c = colDef(table, col)
  const qc = db.q(col)
  const v = (x) => P.add(convertIn(c.type === 'json' ? 'text' : c.type, x, db.dialect))
  switch (op) {
    case 'eq': return val === null ? `${qc} IS NULL` : `${qc} = ${v(val)}`
    case 'neq': return val === null ? `${qc} IS NOT NULL` : `${qc} <> ${v(val)}`
    case 'gt': return `${qc} > ${v(val)}`
    case 'gte': return `${qc} >= ${v(val)}`
    case 'lt': return `${qc} < ${v(val)}`
    case 'lte': return `${qc} <= ${v(val)}`
    case 'like': return `${qc} LIKE ${P.add(String(val))}`
    case 'ilike': return `LOWER(${qc}) LIKE LOWER(${P.add(String(val))})`
    case 'in': {
      const arr = Array.isArray(val) ? val : []
      if (!arr.length) return '1 = 0'
      if (arr.length > 2000) throw badRequest('Te veel waarden in een in-filter')
      return `${qc} IN (${arr.map(x => v(x)).join(', ')})`
    }
    case 'is':
      if (val === null) return `${qc} IS NULL`
      if (val === true || val === false) return `${qc} = ${P.add(db.dialect === 'sqlite' ? (val ? 1 : 0) : val)}`
      throw badRequest('Ongeldige is-waarde')
    case 'contains': {
      // json-array bevat alle waarden
      const arr = Array.isArray(val) ? val : [val]
      return arr.map(x => db.jsonHas(qc, P.add(String(x)))).join(' AND ') || '1 = 1'
    }
    default: throw badRequest(`Onbekend filter: ${op}`)
  }
}

function whereSql(ctx, table, filters, P, { write = false } = {}) {
  const pol = policyFor(table)
  const parts = []
  const pw = write && pol.writeWhere ? pol.writeWhere(ctx, P) : pol.readWhere(ctx, P)
  if (pw === null) return null
  if (pw) parts.push(`(${pw})`)
  for (const f of filters ?? []) parts.push(filterSql(ctx.db, table, f, P))
  return parts.length ? parts.join(' AND ') : '1 = 1'
}

function orderSql(db, table, order) {
  if (!order?.length) return ''
  const parts = []
  for (const [col, asc = true, nullsFirst] of order) {
    colDef(table, col)
    const nf = nullsFirst ?? !asc       // zoals Postgres: oplopend → nulls achteraan
    parts.push(`CASE WHEN ${db.q(col)} IS NULL THEN ${nf ? 0 : 1} ELSE ${nf ? 1 : 0} END`)
    parts.push(`${db.q(col)} ${asc ? 'ASC' : 'DESC'}`)
  }
  return ` ORDER BY ${parts.join(', ')}`
}

// ── SELECT ────────────────────────────────────────────────────────────────

async function doSelect(ctx, table, req) {
  const pol = policyFor(table)
  const sel = parseSelect(table, req.select)
  if (!pol.canRead(ctx)) return { data: req.single === 'one' ? null : (req.single ? null : []), count: 0, error: req.single === 'one' ? notFound() : null }
  const db = ctx.db, P = params()
  const where = whereSql(ctx, table, req.filters, P)
  if (where === null) return finishSingle(req, [], 0)
  let count = null
  if (req.count) {
    const r = await db.query(`SELECT COUNT(*) AS n FROM ${db.q(table)} WHERE ${where}`, P.values)
    count = Number(r.rows[0].n)
    if (req.head) return { data: null, count }
  }
  const order = orderSql(db, table, req.order)
  const limit = Math.min(req.limit ?? MAX_ROWS, MAX_ROWS)
  const sql = db.limit(`SELECT ${sel.cols.map(db.q).join(', ')} FROM ${db.q(table)} WHERE ${where}${order}`, limit, req.offset ?? 0, !!order)
  const r = await db.query(sql, P.values)
  let rows = r.rows.map(row => fromDb(table, row))
  rows = await attachEmbeds(ctx, table, rows, sel)
  return finishSingle(req, rows, count)
}

function notFound() {
  return { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' }
}

function finishSingle(req, rows, count) {
  if (req.single === 'one') {
    if (rows.length !== 1) return { data: null, count, error: notFound() }
    return { data: rows[0], count }
  }
  if (req.single === 'maybe') {
    if (rows.length > 1) return { data: null, count, error: notFound() }
    return { data: rows[0] ?? null, count }
  }
  return { data: rows, count }
}

async function attachEmbeds(ctx, table, rows, sel) {
  for (const e of sel.embeds) {
    const ids = [...new Set(rows.map(r => r[e.fk]).filter(Boolean))]
    const map = new Map()
    if (ids.length) {
      const res = await doSelect(ctx, e.name, {
        select: [...new Set(['id', ...e.spec.cols])].join(', '),
        filters: [['id', 'in', ids]],
      })
      for (const x of res.data ?? []) map.set(x.id, pick(x, e.spec.cols))
    }
    rows = rows.map(r => ({ ...r, [e.name]: map.get(r[e.fk]) ?? null }))
    if (e.inner) rows = rows.filter(r => r[e.name])
  }
  // Alleen de gevraagde kolommen teruggeven (de fk is soms alleen voor de koppeling opgehaald)
  return rows
}

const pick = (o, cols) => Object.fromEntries(cols.filter(c => c in o).map(c => [c, o[c]]))

// ── Schrijven: waarden voorbereiden ────────────────────────────────────────

function prepareRow(ctx, table, raw, op) {
  const pol = policyFor(table)
  const cols = TABLES[table].cols
  const row = {}
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (v === undefined) continue
    const c = cols[k]
    if (!c || c.hidden || c.type === 'bin') continue          // onbekende of verborgen kolommen negeren
    if (pol.protect?.includes(k)) continue
    if (op === 'update' && pol.writable && !pol.writable.includes(k)) continue
    row[k] = v
  }
  Object.assign(row, pol.force?.(ctx, op) ?? {})
  // Eén school: school_id is altijd de school van de gebruiker
  if (cols.school_id && ctx.school && table !== 'organizations' && (op === 'insert' || 'school_id' in row)) row.school_id = ctx.school
  if (op === 'insert') {
    for (const [k, c] of Object.entries(cols)) {
      if (row[k] !== undefined) continue
      if (c.def === 'uuid') row[k] = newId()
      else if (c.def === 'now') row[k] = nowIso()
    }
  }
  return row
}

function dbValues(ctx, table, row) {
  const cols = TABLES[table].cols
  const out = {}
  for (const [k, v] of Object.entries(row)) out[k] = convertIn(cols[k].type, v, ctx.db.dialect)
  return out
}

function checkWrite(ctx, table, op, row) {
  const pol = policyFor(table)
  if (pol.readOnly || !pol.canWrite?.(ctx, op, row)) {
    throw forbidden(op === 'delete' ? 'Je mag dit niet verwijderen.' : 'Je mag dit niet wijzigen.')
  }
}

async function checkRefs(ctx, table, rows) {
  const pol = policyFor(table)
  if (pol.student) {
    if (rows.some(r => !r[pol.student])) throw badRequest(`${pol.student} ontbreekt`)
    await checkLeerlingen(ctx, rows.map(r => r[pol.student]))
  }
  if (pol.checkInsert === 'class_id') {
    const ids = [...new Set(rows.map(r => r.class_id))]
    const P = params(), db = ctx.db
    const r = await db.query(`SELECT COUNT(*) AS n FROM ${db.q('classes')} WHERE ${db.q('id')} IN (${P.list(ids)}) AND ${db.q('school_id')} = ${P.add(ctx.school)}`, P.values)
    if (Number(r.rows[0].n) !== ids.length) throw forbidden()
  }
}

function pkWhere(db, table, rows, P) {
  const pk = pkOf(table)
  if (!rows.length) return '1 = 0'
  if (pk.length === 1) {
    const type = TABLES[table].cols[pk[0]].type
    return `${db.q(pk[0])} IN (${rows.map(r => P.add(convertIn(type, r[pk[0]], db.dialect))).join(', ')})`
  }
  return rows.map(r => `(${pk.map(k => `${db.q(k)} = ${P.add(convertIn(TABLES[table].cols[k].type, r[k], db.dialect))}`).join(' AND ')})`).join(' OR ')
}

async function insertRow(db, table, vals) {
  const P = params()
  const keys = Object.keys(vals)
  await db.query(`INSERT INTO ${db.q(table)} (${keys.map(db.q).join(', ')}) VALUES (${keys.map(k => P.add(vals[k])).join(', ')})`, P.values)
}

async function selectByPk(ctx, table, keyRows, selectSpec) {
  if (!keyRows.length) return []
  const out = []
  for (let i = 0; i < keyRows.length; i += 500) {
    const part = keyRows.slice(i, i + 500)
    const P = params()
    const sel = parseSelect(table, selectSpec)
    const pw = policyFor(table).readWhere(ctx, P)
    const where = `(${pkWhere(ctx.db, table, part, P)})${pw ? ` AND (${pw})` : ''}`
    const r = await ctx.db.query(`SELECT ${sel.cols.map(ctx.db.q).join(', ')} FROM ${ctx.db.q(table)} WHERE ${where}`, P.values)
    out.push(...await attachEmbeds(ctx, table, r.rows.map(x => fromDb(table, x)), sel))
  }
  // Zelfde volgorde als de invoer (zoals PostgREST)
  const pk = pkOf(table)
  const sl = (r) => pk.map(k => String(r[k]).toLowerCase()).join('|')
  const volgorde = new Map(keyRows.map((r, i) => [sl(r), i]))
  return out.sort((a, b) => (volgorde.get(sl(a)) ?? 0) - (volgorde.get(sl(b)) ?? 0))
}

// ── Planning: toetslokaal bewaken en wijzigingen loggen ────────────────────

const LESUUR = /^u([1-9]|10)$/

async function planningVoor(ctx, keys) {
  // keys: [{student_id, date, slot_id}]
  if (!keys.length) return new Map()
  const db = ctx.db, out = new Map()
  for (let i = 0; i < keys.length; i += 300) {
    const P = params()
    const w = keys.slice(i, i + 300).map(k => `(${db.q('student_id')} = ${P.add(k.student_id)} AND ${db.q('date')} = ${P.add(k.date)} AND ${db.q('slot_id')} = ${P.add(k.slot_id)})`).join(' OR ')
    const r = await db.query(`SELECT * FROM ${db.q('schedule_entries')} WHERE ${w}`, P.values)
    for (const row of r.rows.map(x => fromDb('schedule_entries', x))) out.set(`${row.student_id}|${row.date}|${row.slot_id}`, row)
  }
  return out
}

const sleutel = (r) => `${r.student_id}|${r.date}|${r.slot_id}`

async function bewaakToetslokaal(ctx, nieuw, oud) {
  const db = ctx.db
  const toetsen = nieuw.filter(r => r.color === 'yellow' && LESUUR.test(r.slot_id) && oud.get(sleutel(r))?.color !== 'yellow')
  if (!toetsen.length) return
  const P0 = params()
  const [tl] = (await db.query(`SELECT ${db.q('plekken')} FROM ${db.q('toetslokaal')} WHERE ${db.q('school_id')} = ${P0.add(ctx.school)}`, P0.values)).rows
  const plekken = tl?.plekken
  if (plekken == null) return
  const perUur = new Map()
  for (const t of toetsen) {
    const k = `${t.date}|${t.slot_id}`
    if (!perUur.has(k)) perUur.set(k, new Set())
    perUur.get(k).add(t.student_id)
  }
  for (const [k, leerlingen] of perUur) {
    const [date, slot] = k.split('|')
    const P = params()
    const r = await db.query(
      `SELECT COUNT(*) AS n FROM ${db.q('schedule_entries')} e JOIN ${db.q('students')} s ON s.${db.q('id')} = e.${db.q('student_id')}
       WHERE s.${db.q('school_id')} = ${P.add(ctx.school)} AND e.${db.q('date')} = ${P.add(date)} AND e.${db.q('slot_id')} = ${P.add(slot)}
         AND e.${db.q('color')} = 'yellow' AND e.${db.q('student_id')} NOT IN (${P.list([...leerlingen])})`, P.values)
    if (Number(r.rows[0].n) + leerlingen.size > plekken) {
      throw Object.assign(new Error(`Het toetslokaal is vol op dit uur (${plekken} plekken)`), { status: 409 })
    }
  }
}

async function logWijzigingen(ctx, oud, nieuw) {
  if (!ctx.user || ctx.role === 'leerling') return
  const db = ctx.db
  for (const [k, n] of nieuw) {
    const o = oud.get(k)
    const van = o?.color ?? null, naar = n?.color ?? null
    if (van === naar) continue
    const [student_id, date, slot_id] = k.split('|')
    await insertRow(db, 'wijzigingen', dbValues(ctx, 'wijzigingen', {
      id: newId(), school_id: ctx.school, student_id, date, slot_id, van_kleur: van, naar_kleur: naar,
      door: ctx.user.id, door_naam: ctx.naam, created_at: nowIso(),
    }))
  }
}

// ── INSERT / UPSERT ───────────────────────────────────────────────────────

async function doInsert(ctx, table, req, upsert) {
  const raw = Array.isArray(req.values) ? req.values : [req.values]
  if (!raw.length) return { data: [] }
  if (raw.length > 2000) throw badRequest('Te veel rijen in één keer')
  const rows = raw.map(r => prepareRow(ctx, table, r, 'insert'))
  for (const r of rows) checkWrite(ctx, table, 'insert', r)
  await checkRefs(ctx, table, rows)
  await bewaakAfgesloten(ctx, table, rows)

  const db = ctx.db
  const conflict = upsert ? (req.onConflict ? req.onConflict.split(',').map(s => s.trim()) : pkOf(table)) : null
  conflict?.forEach(c => colDef(table, c))
  const isPlanning = table === 'schedule_entries'

  const written = await db.tx(async (tdb) => {
    const tctx = { ...ctx, db: tdb }
    const oud = isPlanning ? await planningVoor(tctx, rows) : null
    const result = []
    const nieuwePlanning = []
    for (const row of rows) {
      let existing = null
      if (conflict) {
        const P = params()
        const w = conflict.map(c => `${tdb.q(c)} = ${P.add(convertIn(TABLES[table].cols[c].type, row[c], tdb.dialect))}`).join(' AND ')
        const r = await tdb.query(`SELECT * FROM ${tdb.q(table)} WHERE ${w}`, P.values)
        existing = r.rows[0] ? fromDb(table, r.rows[0]) : null
      }
      if (existing) {
        if (req.ignoreDuplicates) continue
        // Het bestaande record moet ook voor deze gebruiker te wijzigen zijn
        const P = params()
        const ww = whereSql(tctx, table, [], P, { write: true })
        const pk = pkWhere(tdb, table, [existing], P)
        const ok = ww !== null && (await tdb.query(`SELECT COUNT(*) AS n FROM ${tdb.q(table)} WHERE (${pk}) AND ${ww}`, P.values)).rows[0].n > 0
        if (!ok) throw forbidden('Je mag dit niet wijzigen.')
        const upd = prepareRow(tctx, table, raw[rows.indexOf(row)], 'update')
        for (const k of [...pkOf(table), ...conflict]) delete upd[k]
        checkWrite(tctx, table, 'update', { ...existing, ...upd })
        if (Object.keys(upd).length) {
          const vals = dbValues(tctx, table, upd)
          const P2 = params()
          const sets = Object.keys(vals).map(k => `${tdb.q(k)} = ${P2.add(vals[k])}`).join(', ')
          await tdb.query(`UPDATE ${tdb.q(table)} SET ${sets} WHERE ${pkWhere(tdb, table, [existing], P2)}`, P2.values)
        }
        const merged = { ...existing, ...upd }
        result.push(merged)
        if (isPlanning) nieuwePlanning.push(merged)
      } else {
        if (isPlanning) nieuwePlanning.push(row)
        result.push(row)
      }
    }
    if (isPlanning) await bewaakToetslokaal(tctx, nieuwePlanning, oud)
    for (const row of result) {
      if (rows.includes(row)) {
        try { await insertRow(tdb, table, dbValues(tctx, table, row)) } catch (e) {
          if (tdb.isUniqueViolation(e)) throw Object.assign(new Error('Dit bestaat al.'), { status: 409, code: '23505' })
          throw e
        }
      }
    }
    if (isPlanning) await logWijzigingen(tctx, oud, new Map(nieuwePlanning.map(r => [sleutel(r), r])))
    return result
  })
  if (!req.returning) return { data: null }
  const back = await selectByPk(ctx, table, written, req.select)
  return finishSingle(req, back, null)
}

// ── UPDATE ────────────────────────────────────────────────────────────────

async function doUpdate(ctx, table, req) {
  if (!req.filters?.length) throw badRequest('Een update heeft een filter nodig')
  const upd = prepareRow(ctx, table, req.values, 'update')
  for (const k of pkOf(table)) delete upd[k]
  checkWrite(ctx, table, 'update', upd)
  const pol = policyFor(table)
  if (pol.student && upd[pol.student]) await checkLeerlingen(ctx, [upd[pol.student]])
  if (!Object.keys(upd).length) return { data: req.returning ? [] : null }
  const db = ctx.db
  const isPlanning = table === 'schedule_entries'

  const matched = await db.tx(async (tdb) => {
    const tctx = { ...ctx, db: tdb }
    const P = params()
    const where = whereSql(tctx, table, req.filters, P, { write: true })
    if (where === null) return []
    const r = await tdb.query(`SELECT * FROM ${tdb.q(table)} WHERE ${where}`, P.values)
    const rows = r.rows.map(x => fromDb(table, x))
    if (!rows.length) return []
    // Elke rij afzonderlijk toetsen (bijvoorbeeld de deelnemers van een vergadering)
    for (const row of rows) checkWrite(tctx, table, 'update', { ...row, ...upd })
    await bewaakAfgesloten(tctx, table, [...rows, ...rows.map(x => ({ ...x, ...upd }))])
    let oud
    if (isPlanning) {
      oud = new Map(rows.map(x => [sleutel(x), x]))
      await bewaakToetslokaal(tctx, rows.map(x => ({ ...x, ...upd })), oud)
    }
    const vals = dbValues(tctx, table, upd)
    for (let i = 0; i < rows.length; i += 500) {
      const part = rows.slice(i, i + 500)
      const P2 = params()
      const sets = Object.keys(vals).map(k => `${tdb.q(k)} = ${P2.add(vals[k])}`).join(', ')
      await tdb.query(`UPDATE ${tdb.q(table)} SET ${sets} WHERE ${pkWhere(tdb, table, part, P2)}`, P2.values)
    }
    const merged = rows.map(x => ({ ...x, ...upd }))
    if (isPlanning) await logWijzigingen(tctx, oud, new Map(merged.map(x => [sleutel(x), x])))
    return merged
  })
  if (!req.returning) return { data: null }
  return finishSingle(req, await selectByPk(ctx, table, matched, req.select), null)
}

// ── DELETE ────────────────────────────────────────────────────────────────

async function doDelete(ctx, table, req) {
  if (!req.filters?.length) throw badRequest('Verwijderen heeft een filter nodig')
  checkWrite(ctx, table, 'delete', null)
  const db = ctx.db
  const isPlanning = table === 'schedule_entries'
  const removed = await db.tx(async (tdb) => {
    const tctx = { ...ctx, db: tdb }
    const P = params()
    const where = whereSql(tctx, table, req.filters, P, { write: true })
    if (where === null) return []
    const r = await tdb.query(`SELECT * FROM ${tdb.q(table)} WHERE ${where}`, P.values)
    const rows = r.rows.map(x => fromDb(table, x))
    if (!rows.length) return []
    await bewaakAfgesloten(tctx, table, rows)
    await deleteCascade(tdb, table, rows)
    if (isPlanning) {
      await logWijzigingen(tctx, new Map(rows.map(x => [sleutel(x), x])), new Map(rows.map(x => [sleutel(x), null])))
    }
    return rows
  })
  if (!req.returning) return { data: null }
  const sel = parseSelect(table, req.select)
  return finishSingle(req, removed.map(r => pick(r, sel.cols)), null)
}

// Verwijdert rijen en ruimt verwijzende rijen op (zoals ON DELETE CASCADE /
// SET NULL in Postgres). Zonder toegangscontrole: alleen aanroepen nadat de
// gebruiker de bovenste rijen mocht verwijderen.
export async function deleteCascade(db, table, rows) {
  const pk = pkOf(table)
  if (!rows.length) return
  if (pk.length === 1) {
    const ids = rows.map(r => r[pk[0]])
    for (const [child, def] of Object.entries(TABLES)) {
      for (const [col, c] of Object.entries(def.cols)) {
        if (c.ref !== table) continue
        for (let i = 0; i < ids.length; i += 500) {
          const part = ids.slice(i, i + 500)
          const P = params()
          const inList = `${db.q(col)} IN (${P.list(part)})`
          if ((c.refNull || c.noCascade) && !c.req) {
            await db.query(`UPDATE ${db.q(child)} SET ${db.q(col)} = NULL WHERE ${inList}`, P.values)
          } else {
            const r = await db.query(`SELECT * FROM ${db.q(child)} WHERE ${inList}`, P.values)
            await deleteCascade(db, child, r.rows.map(x => fromDb(child, x)))
          }
        }
      }
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const P = params()
    await db.query(`DELETE FROM ${db.q(table)} WHERE ${pkWhere(db, table, rows.slice(i, i + 500), P)}`, P.values)
  }
}

// ── Ingang ────────────────────────────────────────────────────────────────

export async function handleData(ctx, req) {
  if (ctx.anon) throw Object.assign(new Error('Niet ingelogd'), { status: 401 })
  const table = String(req?.table ?? '')
  if (!TABLES[table] || !POLICIES[table]) throw badRequest(`Onbekende tabel: ${table}`)
  switch (req.op) {
    case 'select': return doSelect(ctx, table, req)
    case 'insert': return doInsert(ctx, table, req, false)
    case 'upsert': return doInsert(ctx, table, req, true)
    case 'update': return doUpdate(ctx, table, req)
    case 'delete': return doDelete(ctx, table, req)
    default: throw badRequest(`Onbekende bewerking: ${req.op}`)
  }
}

// Planning schrijven vanuit de server (verlof, groepswijziging): upsert per
// leerling/dag/uur, met bewaking van het toetslokaal en het wijzigingslog.
// rows: [{ student_id, date, slot_id, color, note }]; skip(oud) → true = niet overschrijven.
export async function schrijfPlanning(tctx, rows, { skip } = {}) {
  const db = tctx.db
  const oud = await planningVoor(tctx, rows)
  const nieuw = []
  for (const r of rows) {
    const o = oud.get(sleutel(r))
    if (skip?.(o)) continue
    nieuw.push({ ...(o ?? {}), ...r })
  }
  await bewaakAfgesloten(tctx, 'schedule_entries', nieuw)
  await bewaakToetslokaal(tctx, nieuw, oud)
  for (const r of nieuw) {
    const o = oud.get(sleutel(r))
    const vals = {
      color: r.color ?? null, note: r.note ?? null,
      updated_by: tctx.user?.id ?? null, updated_at: nowIso(),
    }
    if ('toets_begin' in r) vals.toets_begin = r.toets_begin
    if ('toets_minuten' in r) vals.toets_minuten = r.toets_minuten
    if (o) {
      const v = dbValues(tctx, 'schedule_entries', vals)
      const P = params()
      const sets = Object.keys(v).map(k => `${db.q(k)} = ${P.add(v[k])}`).join(', ')
      await db.query(`UPDATE ${db.q('schedule_entries')} SET ${sets} WHERE ${db.q('id')} = ${P.add(o.id)}`, P.values)
    } else {
      await insertRow(db, 'schedule_entries', dbValues(tctx, 'schedule_entries', {
        id: newId(), student_id: r.student_id, date: r.date, slot_id: r.slot_id, ...vals,
      }))
    }
  }
  await logWijzigingen(tctx, oud, new Map(nieuw.map(r => [sleutel(r), r])))
  return nieuw.length
}
