// Azure Functions (Node, programmeermodel v4). Eén HTTP-functie voor de hele
// API (/api/*) en een timer die het Zermelo-rooster ververst.
import { app } from '@azure/functions'
import { handle } from '../app.js'
import { getDb } from '../lib/db.js'
import { vernieuwAlles } from '../lib/zermelo.js'

app.http('api', {
  route: '{*pad}',
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',      // inloggen regelt Static Web Apps; de API controleert zelf de rol
  handler: async (request) => {
    const url = new URL(request.url)
    let body = null
    if (request.method === 'POST') {
      const tekst = await request.text()
      if (tekst) {
        try { body = JSON.parse(tekst) } catch { return { status: 400, jsonBody: { error: { message: 'Ongeldige JSON' } } } }
      }
    }
    const res = await handle({
      method: request.method,
      path: url.pathname,
      headers: Object.fromEntries(request.headers.entries()),
      query: Object.fromEntries(url.searchParams.entries()),
      body,
    })
    return { status: res.status, headers: res.headers, body: res.body }
  },
})

app.timer('zermeloVernieuwen', {
  schedule: '0 5 * * * *',       // elk uur, 5 minuten over
  handler: async () => {
    try { await vernieuwAlles(await getDb()) } catch (e) { console.error('Zermelo-timer:', e.message) }
  },
})
