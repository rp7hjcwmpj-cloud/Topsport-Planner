// De API los van Azure Functions: handle({ method, path, headers, query, body })
// → { status, headers, body }. Zo draait dezelfde code in Azure Functions
// (functions/api.js) en in de lokale ontwikkelserver (scripts/dev-server.mjs).
import { getDb } from './lib/db.js'
import { buildContext } from './lib/auth.js'
import { handleData } from './lib/data.js'
import { handleRpc } from './lib/rpc.js'
import { handleMe, handleBeheer, handleCodeLogin } from './lib/beheer.js'
import { handleToetsMail } from './lib/toetsmail.js'
import { handleZermelo } from './lib/zermelo.js'
import { uploadBestand, downloadBestand } from './lib/bestand.js'

const json = (status, body) => ({ status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) })

export async function handle(req) {
  const headers = Object.fromEntries(Object.entries(req.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  const path = String(req.path ?? '').replace(/^\/?api\/?/, '').replace(/\/+$/, '')
  const method = String(req.method ?? 'GET').toUpperCase()
  try {
    const db = await getDb()

    if (path === 'health') {
      await db.query('SELECT 1 AS ok')
      return json(200, { ok: true, dialect: db.dialect })
    }
    if (path === 'code-login' && method === 'POST') {
      return json(200, await handleCodeLogin(db, req.body, headers['x-forwarded-for']?.split(',')[0] ?? ''))
    }

    const ctx = await buildContext(headers, { db })

    if (path === 'me') return json(200, await handleMe(ctx))
    if (path === 'db' && method === 'POST') {
      const r = await handleData(ctx, req.body)
      if (r.error) return json(406, { data: null, error: r.error })
      return json(200, r)
    }
    if (path.startsWith('rpc/') && method === 'POST') {
      return json(200, { data: await handleRpc(ctx, path.slice(4), req.body) })
    }
    if (path === 'beheer' && method === 'POST') return json(200, await handleBeheer(ctx, req.body))
    if (path === 'toets-mail' && method === 'POST') return json(200, await handleToetsMail(ctx, req.body))
    if (path === 'zermelo' && method === 'POST') return json(200, { data: await handleZermelo(ctx, req.body) })
    if (path === 'bestand' && method === 'POST') return json(200, await uploadBestand(ctx, req.body))
    if (path === 'bestand' && method === 'GET') {
      const b = await downloadBestand(ctx, req.query?.id)
      return {
        status: 200,
        headers: {
          'Content-Type': b.type,
          'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(b.naam)}`,
          'Cache-Control': 'private, no-store',
        },
        body: b.inhoud,
      }
    }
    return json(404, { error: { message: 'Niet gevonden' } })
  } catch (e) {
    const status = e.status ?? 500
    if (status >= 500) console.error(e)
    return json(status, { data: null, error: { message: status >= 500 && !e.status ? 'Er ging iets mis op de server.' : e.message, code: e.code ?? String(status) } })
  }
}
