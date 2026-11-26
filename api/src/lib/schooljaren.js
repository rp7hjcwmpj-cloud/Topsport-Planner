// Schooljaren: het huidige jaar van de school, jaren afsluiten (archief, alleen
// bekijken) en per jaar de klas, het leerjaar, de onderwijssoort en de vakken
// van elke leerling vastleggen (tabel leerling_jaren).
import { params, selectRows, badRequest, forbidden, newId, nowIso } from './db.js'

// Per tabel de datum die bepaalt in welk schooljaar een rij valt
const DATUM_KOLOM = {
  schedule_entries: 'date', huiswerk_cards: 'date', coach_talks: 'talk_date', vergaderingen: 'datum',
  verlof_aanvragen: 'datum_van', aanwezigheid: 'datum', toets_surveillanten: 'datum', ziekmeldingen: 'van',
  toetsen_import: 'datum',
}
// Tabellen die direct aan een schooljaar hangen
const JAAR_KOLOM = { school_periods: 'school_year_id', spec_days: 'school_year_id' }

async function afgeslotenJaren(ctx) {
  if (!ctx.school) return []
  if (ctx._afgesloten) return ctx._afgesloten
  const q = ctx.db.q, P = params()
  const rows = await selectRows(ctx.db, 'school_years', `SELECT * FROM ${q('school_years')} WHERE ${q('school_id')} = ${P.add(ctx.school)} AND ${q('afgesloten')} = 1`, P)
  ctx._afgesloten = rows
  return rows
}

// Gooit een fout als een van de rijen in een afgesloten schooljaar valt.
// Wordt aangeroepen bij elk schrijven via de data-API en bij planning vanuit de server.
export async function bewaakAfgesloten(ctx, table, rows) {
  // Een afgesloten jaar zelf niet wijzigen of verwijderen (heropenen gaat via schooljaar_afsluiten)
  if (table === 'school_years' && rows?.some(r => r?.afgesloten)) throw forbidden('Dit schooljaar is afgesloten. Heropen het eerst.')
  const dk = DATUM_KOLOM[table], jk = JAAR_KOLOM[table]
  if ((!dk && !jk) || !rows?.length) return
  const jaren = await afgeslotenJaren(ctx)
  if (!jaren.length) return
  for (const r of rows) {
    if (!r) continue
    if (jk && r[jk] && jaren.some(j => j.id === String(r[jk]).toLowerCase())) {
      throw forbidden('Dit schooljaar is afgesloten en kan alleen worden bekeken.')
    }
    const d = dk ? String(r[dk] ?? '').slice(0, 10) : ''
    if (d && jaren.some(j => j.year_from && j.year_to && d >= j.year_from && d <= j.year_to)) {
      const j = jaren.find(x => d >= x.year_from && d <= x.year_to)
      throw forbidden(`Schooljaar ${j.label} is afgesloten en kan alleen worden bekeken.`)
    }
  }
}

async function jaar(ctx, id) {
  const q = ctx.db.q, P = params()
  const [j] = await selectRows(ctx.db, 'school_years', `SELECT * FROM ${q('school_years')} WHERE ${q('id')} = ${P.add(String(id ?? '').toLowerCase())} AND ${q('school_id')} = ${P.add(ctx.school)}`, P)
  if (!j) throw Object.assign(new Error('Schooljaar niet gevonden.'), { status: 404 })
  return j
}
const bool = (db, v) => (db.dialect === 'sqlite' ? (v ? 1 : 0) : !!v)

// Klas, leerjaar, onderwijssoort en vakken van alle leerlingen bewaren bij dit jaar
export async function schooljaar_vastleggen(ctx, { p_jaar }) {
  if (!ctx.heeftRecht('instellingen')) throw forbidden()
  const j = await jaar(ctx, p_jaar)
  if (j.afgesloten) throw badRequest('Dit schooljaar is afgesloten; heropen het eerst.')
  const db = ctx.db, q = db.q
  let P = params()
  const lln = await selectRows(db, 'students', `SELECT * FROM ${q('students')} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P)
  await db.tx(async (tdb) => {
    P = params()
    await tdb.query(`DELETE FROM ${q('leerling_jaren')} WHERE ${q('school_year_id')} = ${P.add(j.id)}`, P.values)
    for (const s of lln) {
      P = params()
      await tdb.query(`INSERT INTO ${q('leerling_jaren')} (${['id', 'school_id', 'school_year_id', 'student_id', 'naam', 'klass', 'year', 'onderwijssoort', 'vakken', 'vakken_per_periode', 'created_at'].map(q).join(', ')})
        VALUES (${P.list([newId(), ctx.school, j.id, s.id, s.name ?? null, s.klass ?? null, s.year ?? null, s.onderwijssoort ?? null,
          JSON.stringify(Array.isArray(s.vakken) ? s.vakken : []), JSON.stringify(s.vakken_per_periode ?? {}), nowIso()])})`, P.values)
    }
    P = params()
    await tdb.query(`UPDATE ${q('school_years')} SET ${q('vastgelegd_op')} = ${P.add(nowIso())} WHERE ${q('id')} = ${P.add(j.id)}`, P.values)
  })
  return { ok: true, aantal: lln.length }
}

// Dit jaar wordt het huidige jaar van de school (alle andere niet meer)
export async function schooljaar_huidig(ctx, { p_jaar }) {
  if (!ctx.heeftRecht('instellingen')) throw forbidden()
  const j = await jaar(ctx, p_jaar)
  if (j.afgesloten) throw badRequest('Een afgesloten schooljaar kan niet het huidige jaar zijn; heropen het eerst.')
  const db = ctx.db, q = db.q
  await db.tx(async (tdb) => {
    let P = params()
    await tdb.query(`UPDATE ${q('school_years')} SET ${q('huidig')} = ${P.add(bool(tdb, false))} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P.values)
    P = params()
    await tdb.query(`UPDATE ${q('school_years')} SET ${q('huidig')} = ${P.add(bool(tdb, true))} WHERE ${q('id')} = ${P.add(j.id)}`, P.values)
  })
  return { ok: true }
}

// Afsluiten (eerst vastleggen) of heropenen. Heropenen kan alleen de beheerder.
export async function schooljaar_afsluiten(ctx, { p_jaar, p_afgesloten }) {
  const sluiten = p_afgesloten !== false
  if (sluiten ? !ctx.heeftRecht('instellingen') : !ctx.isAdmin) throw forbidden(sluiten ? undefined : 'Alleen een beheerder kan een schooljaar heropenen.')
  const j = await jaar(ctx, p_jaar)
  if (sluiten && j.huidig) throw badRequest('Het huidige schooljaar kan niet worden afgesloten. Maak eerst een ander jaar het huidige.')
  if (sluiten && !j.vastgelegd_op) await schooljaar_vastleggen(ctx, { p_jaar: j.id })
  const q = ctx.db.q, P = params()
  await ctx.db.query(`UPDATE ${q('school_years')} SET ${q('afgesloten')} = ${P.add(bool(ctx.db, sluiten))} WHERE ${q('id')} = ${P.add(j.id)}`, P.values)
  return { ok: true }
}
