// Databaselaag met twee dialecten:
//   mssql  — Azure SQL (productie), via het pakket mssql
//   sqlite — lokaal ontwikkelen en testen, via node:sqlite (ingebouwd in Node 22+)
//
// Alle SQL in de app gebruikt benoemde parameters (@p0, @p1, ...) en
// identifiers via q(). Waarden worden bij lezen en schrijven omgezet volgens
// het schema (uuid, bool, date, time, ts, json).
import { randomUUID } from 'node:crypto'
import { TABLES } from './schema.js'

let _db = null

export async function getDb() {
  if (_db) return _db
  const url = process.env.SQLITE_PATH
  if (url) _db = await openSqlite(url)
  else _db = await openMssql()
  return _db
}

// Voor tests: een eigen database instellen
export function setDb(db) { _db = db }

export const newId = () => randomUUID()
export const nowIso = () => new Date().toISOString()

// ── Omzetten van waarden ──────────────────────────────────────────────────

const pad = (n, l = 2) => String(n).padStart(l, '0')

function toDateStr(v) {
  if (v == null) return null
  if (v instanceof Date) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`
  return String(v).slice(0, 10)
}
function toTimeStr(v) {
  if (v == null) return null
  if (v instanceof Date) return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}:${pad(v.getUTCSeconds())}`
  const s = String(v)
  return /^\d{1,2}:\d{2}$/.test(s) ? `${s.padStart(5, '0')}:00` : s.slice(0, 8)
}
function toTsStr(v) {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  const d = new Date(v)
  return isNaN(d) ? String(v) : d.toISOString()
}

// Van database naar JSON
export function fromDb(table, row) {
  const cols = TABLES[table]?.cols
  if (!cols || !row) return row
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    const c = cols[k]
    if (!c) { out[k] = v; continue }
    out[k] = convertOut(c.type, v)
  }
  return out
}

export function convertOut(type, v) {
  if (v == null) return null
  switch (type) {
    case 'uuid': return String(v).toLowerCase()
    case 'bool': return v === true || v === 1 || v === '1'
    case 'int': return typeof v === 'bigint' ? Number(v) : Number(v)
    case 'num': return Number(v)
    case 'date': return toDateStr(v)
    case 'time': return toTimeStr(v)
    case 'ts': return toTsStr(v)
    case 'json':
      if (typeof v !== 'string') return v
      try { return JSON.parse(v) } catch { return null }
    case 'bin': return v
    default: return typeof v === 'string' ? v : String(v)
  }
}

// Van JSON naar database (voor een kolom met bekend type)
export function convertIn(type, v, dialect) {
  if (v === undefined) return undefined
  if (v === null) return null
  switch (type) {
    case 'uuid': {
      const s = String(v).toLowerCase()
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) throw badRequest(`Ongeldige id: ${String(v).slice(0, 40)}`)
      return s
    }
    case 'bool': return dialect === 'sqlite' ? (v ? 1 : 0) : !!v
    case 'int': {
      const n = Number(v)
      if (!Number.isFinite(n)) throw badRequest('Ongeldig getal')
      return Math.trunc(n)
    }
    case 'num': {
      const n = Number(v)
      if (!Number.isFinite(n)) throw badRequest('Ongeldig getal')
      return n
    }
    case 'date': {
      const s = toDateStr(v)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw badRequest(`Ongeldige datum: ${String(v).slice(0, 20)}`)
      return s
    }
    case 'time': {
      const s = toTimeStr(v)
      if (!/^\d{2}:\d{2}:\d{2}$/.test(s)) throw badRequest('Ongeldige tijd')
      return s
    }
    case 'ts': return toTsStr(v)
    case 'json': return JSON.stringify(v)
    case 'bin': return v
    default: return String(v)
  }
}

export function badRequest(msg) {
  const e = new Error(msg); e.status = 400; return e
}
export function forbidden(msg = 'Geen toegang') {
  const e = new Error(msg); e.status = 403; return e
}

// ── SQLite ─────────────────────────────────────────────────────────────────

async function openSqlite(path) {
  const { DatabaseSync } = await import('node:sqlite')
  const raw = new DatabaseSync(path)
  raw.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;')
  // Transacties na elkaar (één verbinding); geneste transacties via savepoints
  const { AsyncLocalStorage } = await import('node:async_hooks')
  const inTx = new AsyncLocalStorage()
  let slot = Promise.resolve()
  let spNr = 0
  const run = (sql, params = {}) => {
    const st = raw.prepare(sql)
    st.setAllowBareNamedParameters?.(true)
    const p = {}
    for (const [k, v] of Object.entries(params)) p[k] = v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v)
    if (/^\s*(select|with)\b/i.test(sql)) return { rows: st.all(p), rowsAffected: 0 }
    const r = st.run(p)
    return { rows: [], rowsAffected: Number(r.changes) }
  }
  const db = {
    dialect: 'sqlite',
    q: (id) => `"${id}"`,
    async query(sql, params) { return run(sql, params) },
    async tx(fn) {
      if (inTx.getStore()) {
        const sp = `sp${spNr++}`
        raw.exec(`SAVEPOINT ${sp}`)
        try { const r = await fn(db); raw.exec(`RELEASE ${sp}`); return r } catch (e) { raw.exec(`ROLLBACK TO ${sp}`); raw.exec(`RELEASE ${sp}`); throw e }
      }
      let vrij
      const vorige = slot
      slot = new Promise(r => { vrij = r })
      await vorige
      try {
        raw.exec('BEGIN IMMEDIATE')
        try {
          const r = await inTx.run(true, () => fn(db))
          raw.exec('COMMIT')
          return r
        } catch (e) { raw.exec('ROLLBACK'); throw e }
      } finally { vrij() }
    },
    limit(sql, limit, offset, hasOrder) {
      if (limit == null && !offset) return sql
      return `${sql} LIMIT ${limit ?? -1} OFFSET ${offset || 0}`
    },
    isUniqueViolation: (e) => /UNIQUE constraint failed/i.test(e?.message ?? ''),
    jsonHas: (col, p) => `EXISTS (SELECT 1 FROM json_each(${col}) WHERE value = ${p})`,
    lower: (x) => `LOWER(${x})`,
    exec(sql) { raw.exec(sql) },
    // rows: objecten met dezelfde sleutels (al omgezet met convertIn)
    async bulkInsert(table, cols, rows) {
      if (!rows.length) return
      const st = raw.prepare(`INSERT INTO "${table}" (${cols.map(c => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
      raw.exec('BEGIN')
      try {
        for (const r of rows) st.run(...cols.map(c => (r[c] === undefined ? null : typeof r[c] === 'boolean' ? (r[c] ? 1 : 0) : r[c])))
        raw.exec('COMMIT')
      } catch (e) { raw.exec('ROLLBACK'); throw e }
    },
    close() { raw.close() },
  }
  return db
}

// ── Azure SQL ──────────────────────────────────────────────────────────────

async function openMssql() {
  const sql = (await import('mssql')).default
  const cs = process.env.AZURE_SQL_CONNECTION_STRING
  let config
  if (cs) {
    config = cs   // mssql accepteert een connection string
  } else {
    // Managed identity / Entra-authenticatie zonder wachtwoord
    config = {
      server: process.env.AZURE_SQL_SERVER,
      database: process.env.AZURE_SQL_DATABASE,
      options: { encrypt: true },
      authentication: {
        type: process.env.AZURE_SQL_AUTH || 'azure-active-directory-default',
        options: process.env.AZURE_SQL_CLIENT_ID ? { clientId: process.env.AZURE_SQL_CLIENT_ID } : {},
      },
    }
    if (!config.server || !config.database) {
      throw new Error('Geen database ingesteld: zet AZURE_SQL_CONNECTION_STRING of AZURE_SQL_SERVER + AZURE_SQL_DATABASE (of SQLITE_PATH voor lokaal).')
    }
  }
  const pool = await new sql.ConnectionPool(config).connect()

  const bind = (req, params = {}) => {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) req.input(k, sql.NVarChar, null)
      else if (typeof v === 'boolean') req.input(k, sql.Bit, v)
      else if (typeof v === 'number') req.input(k, Number.isInteger(v) ? sql.BigInt : sql.Float, v)
      else if (Buffer.isBuffer(v)) req.input(k, sql.VarBinary(sql.MAX), v)
      else req.input(k, sql.NVarChar(sql.MAX), String(v))
    }
    return req
  }
  const makeDb = (conn, inTx) => {
    const db = {
      dialect: 'mssql',
      q: (id) => `[${id}]`,
      async query(text, params) {
        const r = await bind(new sql.Request(conn), params).query(text)
        return { rows: r.recordset ?? [], rowsAffected: (r.rowsAffected ?? []).reduce((a, b) => a + b, 0) }
      },
      async tx(fn) {
        if (inTx) return fn(db)
        const t = new sql.Transaction(pool)
        await t.begin()
        try {
          const r = await fn(makeDb(t, true))
          await t.commit()
          return r
        } catch (e) {
          try { await t.rollback() } catch {}
          throw e
        }
      },
      limit(text, limit, offset, hasOrder) {
        if (limit == null && !offset) return text
        const order = hasOrder ? '' : ' ORDER BY (SELECT NULL)'
        return `${text}${order} OFFSET ${offset || 0} ROWS${limit != null ? ` FETCH NEXT ${limit} ROWS ONLY` : ''}`
      },
      isUniqueViolation: (e) => e?.number === 2627 || e?.number === 2601,
      jsonHas: (col, p) => `EXISTS (SELECT 1 FROM OPENJSON(${col}) WHERE [value] = ${p})`,
      lower: (x) => `LOWER(${x})`,
      async exec(text) { await new sql.Request(conn).batch(text) },
      // Snel veel rijen invoegen (importscript). types: { kolom: schematype }
      async bulkInsert(table, cols, rows, types = {}) {
        if (!rows.length) return
        const T = {
          uuid: sql.UniqueIdentifier, text: sql.NVarChar(sql.MAX), long: sql.NVarChar(sql.MAX), json: sql.NVarChar(sql.MAX),
          int: sql.Int, num: sql.Decimal(6, 2), bool: sql.Bit, date: sql.Date, time: sql.Time(0), ts: sql.DateTimeOffset(3),
        }
        for (let i = 0; i < rows.length; i += 5000) {
          const t = new sql.Table(table)
          t.create = false
          for (const c of cols) t.columns.add(c, T[types[c]] ?? sql.NVarChar(sql.MAX), { nullable: true })
          for (const r of rows.slice(i, i + 5000)) {
            t.rows.add(...cols.map(c => {
              const v = r[c]
              if (v == null) return null
              if (types[c] === 'date') return new Date(`${v}T00:00:00Z`)
              if (types[c] === 'ts') return new Date(v)
              if (types[c] === 'time') return new Date(`1970-01-01T${String(v).slice(0, 8)}Z`)
              return v
            }))
          }
          await new sql.Request(conn).bulk(t)
        }
      },
      close() { return pool.close() },
    }
    return db
  }
  return makeDb(pool, false)
}

// ── Kleine helpers voor handgeschreven SQL ─────────────────────────────────

// Bouwt parameters op: const P = params(); `... = ${P.add(x)}`
export function params() {
  const values = {}
  let i = 0
  return {
    values,
    add(v) { const k = `p${i++}`; values[k] = v; return `@${k}` },
    list(arr) { return arr.map(v => this.add(v)).join(', ') },
  }
}

export async function selectRows(db, table, sql, p) {
  const r = await db.query(sql, p?.values ?? p ?? {})
  return r.rows.map(row => fromDb(table, row))
}
