// PTA-documenten: opgeslagen in de database (varbinary), zodat er geen
// aparte opslag nodig is.
//   POST /api/bestand { leerjaar, bestandsnaam, contentType, base64 }  → { id }
//   GET  /api/bestand?id=...                                           → het bestand
import { params, newId, nowIso, badRequest, forbidden } from './db.js'

const MAX = 15 * 1024 * 1024

export async function uploadBestand(ctx, body) {
  if (ctx.anon || !ctx.heeftRecht?.('instellingen')) throw forbidden()
  const naam = String(body?.bestandsnaam ?? '').replace(/[\\/]/g, '_').slice(0, 200)
  const leerjaar = String(body?.leerjaar ?? '').slice(0, 40)
  const type = String(body?.contentType || 'application/pdf').slice(0, 100)
  if (!naam || !leerjaar || !body?.base64) throw badRequest('Kies een bestand en een leerjaar.')
  const buf = Buffer.from(String(body.base64), 'base64')
  if (buf.length > MAX) throw badRequest('Het bestand is groter dan 15 MB.')
  const id = newId()
  const db = ctx.db, q = db.q, P = params()
  await db.query(`INSERT INTO ${q('pta_documenten')} (${['id', 'school_id', 'leerjaar', 'bestandsnaam', 'pad', 'grootte', 'inhoud', 'content_type', 'geupload_door', 'created_at'].map(q).join(', ')})
    VALUES (${P.list([id, ctx.school, leerjaar, naam, `${ctx.school}/${id}`, buf.length, buf, type, ctx.user?.id ?? null, nowIso()])})`, P.values)
  return { id }
}

export async function downloadBestand(ctx, id) {
  if (ctx.anon || !ctx.school) throw forbidden()
  const db = ctx.db, q = db.q, P = params()
  const [r] = (await db.query(`SELECT ${q('bestandsnaam')} AS naam, ${q('inhoud')} AS inhoud, ${q('content_type')} AS type FROM ${q('pta_documenten')} WHERE ${q('id')} = ${P.add(String(id).toLowerCase())} AND ${q('school_id')} = ${P.add(ctx.school)}`, P.values)).rows
  if (!r) throw Object.assign(new Error('Niet gevonden'), { status: 404 })
  return { naam: r.naam, type: r.type || 'application/octet-stream', inhoud: Buffer.from(r.inhoud) }
}
