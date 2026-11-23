// Datalaag van de app. Heeft dezelfde vorm als supabase-js (zodat de
// Plan-it-pagina's ongewijzigd konden blijven), maar praat met de eigen API
// (/api) op Azure, die de gegevens in Azure SQL bewaart.
//
//   supabase.from('students').select('id, name').eq('klass', 'H4').order('name')
//   supabase.rpc('verlof_beoordelen', { p_id, p_akkoord: true })
//   supabase.functions.invoke('toets-mail', { body })

const TOKEN_KEY = 'wp_code_token'   // toegangsbewijs na inloggen met een code (klasscherm, ouder)

export function getCodeToken() {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}
export function setCodeToken(t) {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY) } catch {}
}

export async function apiFetch(path, { method = 'POST', body, raw = false } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  const t = getCodeToken()
  if (t) headers['x-wp-token'] = t
  let res
  try {
    res = await fetch(`/api/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' })
  } catch {
    return { data: null, error: { message: 'Geen verbinding met de server.' }, status: 0 }
  }
  if (raw) return res
  let j = null
  try { j = await res.json() } catch {}
  if (res.status === 401 && t) setCodeToken(null)
  if (!res.ok) return { data: null, error: j?.error ?? { message: `Fout ${res.status}` }, status: res.status, count: null }
  return { ...(j ?? {}), error: j?.error ?? null, status: res.status }
}

// '(a,b,"c d")' → ['a','b','c d']
function parseLijst(v) {
  if (Array.isArray(v)) return v
  return String(v).replace(/^\(|\)$/g, '').split(',').map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean)
}

class Query {
  constructor(table) {
    this.req = { table, op: 'select', filters: [], order: [] }
  }
  // ── bewerkingen ──
  select(columns = '*', opts = {}) {
    if (this.req.op === 'select') {
      this.req.select = columns
      if (opts.count) this.req.count = opts.count
      if (opts.head) this.req.head = true
    } else {
      this.req.returning = true
      this.req.select = columns
    }
    return this
  }
  insert(values) { Object.assign(this.req, { op: 'insert', values }); return this }
  upsert(values, opts = {}) {
    Object.assign(this.req, { op: 'upsert', values, onConflict: opts.onConflict, ignoreDuplicates: !!opts.ignoreDuplicates })
    return this
  }
  update(values) { Object.assign(this.req, { op: 'update', values }); return this }
  delete() { this.req.op = 'delete'; return this }
  // ── filters ──
  _f(col, op, val) { this.req.filters.push([col, op, val]); return this }
  eq(c, v) { return this._f(c, 'eq', v) }
  neq(c, v) { return this._f(c, 'neq', v) }
  gt(c, v) { return this._f(c, 'gt', v) }
  gte(c, v) { return this._f(c, 'gte', v) }
  lt(c, v) { return this._f(c, 'lt', v) }
  lte(c, v) { return this._f(c, 'lte', v) }
  like(c, v) { return this._f(c, 'like', v) }
  ilike(c, v) { return this._f(c, 'ilike', v) }
  in(c, v) { return this._f(c, 'in', parseLijst(v)) }
  is(c, v) { return this._f(c, 'is', v) }
  contains(c, v) { return this._f(c, 'contains', v) }
  not(c, op, v) { return this._f(c, 'not', { op, value: op === 'in' ? parseLijst(v) : v }) }
  match(obj) { Object.entries(obj).forEach(([k, v]) => this.eq(k, v)); return this }
  // ── volgorde en aantallen ──
  order(col, { ascending = true, nullsFirst } = {}) { this.req.order.push([col, ascending, nullsFirst]); return this }
  limit(n) { this.req.limit = n; return this }
  range(from, to) { this.req.offset = from; this.req.limit = to - from + 1; return this }
  single() { this.req.single = 'one'; return this }
  maybeSingle() { this.req.single = 'maybe'; return this }
  // ── uitvoeren ──
  async _run() {
    const r = await apiFetch('db', { body: this.req })
    return { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null, status: r.status }
  }
  then(resolve, reject) { return this._run().then(resolve, reject) }
}

// De ingelogde gebruiker (gezet door AuthContext), voor supabase.auth.getUser()
let huidigeGebruiker = null
export function setHuidigeGebruiker(u) { huidigeGebruiker = u }

const functieRoutes = { 'toets-mail': 'toets-mail', 'beheer-rollen': 'beheer' }

export const supabase = {
  auth: {
    getUser: async () => ({ data: { user: huidigeGebruiker }, error: null }),
  },
  from: (table) => new Query(table),
  rpc: async (name, args) => {
    const r = await apiFetch(`rpc/${name}`, { body: args ?? {} })
    return { data: r.data ?? null, error: r.error ?? null }
  },
  functions: {
    invoke: async (name, { body } = {}) => {
      const route = functieRoutes[name]
      if (!route) return { data: null, error: { message: `Onbekende functie ${name}` } }
      const r = await apiFetch(route, { body })
      if (r.error) return { data: null, error: r.error }
      const { status, error, ...data } = r
      return { data, error: null }
    },
  },
}

export const api = apiFetch
