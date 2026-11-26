// Lokale ontwikkelserver: de API op http://localhost:7071 met een nagebootste
// Microsoft-inlog (/.auth/login/aad), zoals Static Web Apps die in Azure levert.
// Start met: npm run dev:api (en npm run dev voor de frontend).
//
// Database:
// - Standaard SQLite in api/.dev/ (niets in te stellen).
// - Azure SQL: zet AZURE_SQL_CONNECTION_STRING (of AZURE_SQL_SERVER +
//   AZURE_SQL_DATABASE) in api/local.settings.json (staat in .gitignore).
//   Ontbreken de tabellen nog, start dan één keer met: npm run dev:api -- --maak-tabellen
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Instellingen uit api/local.settings.json (zelfde bestand als de Azure Functions-tools).
// Wat al in de omgeving staat, gaat voor.
const settingsPad = resolve(root, 'api/local.settings.json')
if (existsSync(settingsPad)) {
  let values
  try { values = JSON.parse(readFileSync(settingsPad, 'utf8')).Values ?? {} } catch (e) {
    console.error(`api/local.settings.json is geen geldige JSON: ${e.message}`)
    process.exit(1)
  }
  for (const [k, v] of Object.entries(values)) {
    if (process.env[k] === undefined && v !== '' && v != null) process.env[k] = String(v)
  }
}

const azure = !process.env.SQLITE_PATH && Boolean(process.env.AZURE_SQL_CONNECTION_STRING || process.env.AZURE_SQL_SERVER)
if (azure && /<[^>]+>/.test(process.env.AZURE_SQL_CONNECTION_STRING ?? '')) {
  console.error('De connection string in api/local.settings.json bevat nog <...>-plaatshouders. Vul de echte waarde in.')
  process.exit(1)
}
if (!azure) process.env.SQLITE_PATH ||= resolve(root, 'api/.dev/weekplanning.sqlite')
process.env.CODE_TOKEN_SECRET ||= 'alleen-voor-lokaal-ontwikkelen-0123456789'
process.env.SCHOOL_NAAM ||= 'Parmant Joris'
// Bij de echte database geen standaard-beheerder: alleen wat expliciet is ingesteld.
if (!azure) process.env.BOOTSTRAP_ADMIN_EMAILS ||= 'beheerder@school.nl'
if (!azure) mkdirSync(dirname(process.env.SQLITE_PATH), { recursive: true })

const { getDb } = await import('../api/src/lib/db.js')
const { ddl, sqliteOntbrekendeKolommen, tabelNamen } = await import('../api/src/lib/ddl.js')
const { handle } = await import('../api/src/app.js')

let db
try {
  db = await getDb()
} catch (e) {
  console.error(`Kan niet verbinden met de database: ${e.message}`)
  if (azure) {
    const m = String(e.message)
    if (/Active Directory only authentication/i.test(m)) {
      console.error('De server accepteert alleen Microsoft-accounts (Entra ID), geen gebruikersnaam + wachtwoord.')
      console.error('Gebruik AZURE_SQL_SERVER + AZURE_SQL_DATABASE in plaats van de connection string (zie README).')
    } else if (/Login failed/i.test(m)) {
      console.error('De server is bereikbaar, maar de inlog klopt niet: controleer gebruiker en wachtwoord in de connection string.')
    } else {
      console.error('Controleer de connection string, en vraag IT of jouw IP-adres in de firewall van de SQL-server is toegelaten.')
    }
  }
  process.exit(1)
}

if (!azure) {
  for (const stmt of ddl('sqlite')) db.exec(stmt)
  // Nieuwe kolommen ook in een bestaande testdatabase
  for (const t of tabelNamen()) {
    const bestaand = (await db.query(`SELECT name FROM pragma_table_info('${t}')`)).rows.map(r => r.name)
    for (const stmt of sqliteOntbrekendeKolommen(t, bestaand)) db.exec(stmt)
  }
} else if (process.argv.includes('--maak-tabellen')) {
  try {
    for (const stmt of ddl('mssql')) await db.exec(stmt)
  } catch (e) {
    console.error(`Tabellen aanmaken mislukt: ${e.message}`)
    if (/permission denied/i.test(e.message)) {
      console.error('Dit account mag geen tabellen aanmaken. Vraag IT om tijdelijk de rol db_ddladmin, of laat IT database/schema.sql uitvoeren.')
    }
    process.exit(1)
  }
  console.log('Tabellen en indexen aangemaakt (bestaande overgeslagen).')
} else {
  const r = await db.query(`SELECT OBJECT_ID(N'dbo.organizations', N'U') AS id`)
  if (r.rows[0]?.id == null) {
    console.error('De database is bereikbaar, maar de tabellen bestaan nog niet.')
    console.error('Voer database/schema.sql uit, of start één keer met: npm run dev:api -- --maak-tabellen')
    process.exit(1)
  }
}
const dbNaam = azure ? 'Azure SQL' : `SQLite: ${process.env.SQLITE_PATH}`

const PORT = Number(process.env.PORT ?? 7071)
const cookie = (req, naam) => (req.headers.cookie ?? '').split(';').map(s => s.trim()).find(s => s.startsWith(`${naam}=`))?.slice(naam.length + 1)

function principal(req) {
  const c = cookie(req, 'dev_principal')
  if (!c) return null
  try { return JSON.parse(Buffer.from(decodeURIComponent(c), 'base64').toString()) } catch { return null }
}

const loginPagina = (terug) => `<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Testinlog</title><body style="font-family:system-ui;background:#F7F5F2;display:grid;place-items:center;min-height:100vh;margin:0">
<form method="post" style="background:#fff;padding:28px;border-radius:14px;box-shadow:0 2px 12px rgba(0,0,0,.08);width:min(360px,90vw)">
<h2 style="margin:0 0 6px">Testinlog</h2><p style="margin:0 0 18px;color:#77756F;font-size:14px">Lokaal nagebootst — in Azure is dit de Microsoft-inlog.</p>
<label style="font-size:13px">E-mailadres<input name="email" value="beheerder@school.nl" style="display:block;width:100%;box-sizing:border-box;margin:4px 0 12px;padding:9px;border:1px solid #ddd;border-radius:8px"></label>
<label style="font-size:13px">Naam<input name="naam" value="Test Beheerder" style="display:block;width:100%;box-sizing:border-box;margin:4px 0 16px;padding:9px;border:1px solid #ddd;border-radius:8px"></label>
<input type="hidden" name="terug" value="${String(terug).replace(/"/g, '&quot;')}">
<button style="width:100%;padding:10px;border:0;border-radius:8px;background:#1E1F22;color:#fff;font-weight:600">Inloggen</button></form></body></html>`

async function leesBody(req) {
  const delen = []
  for await (const d of req) delen.push(d)
  return Buffer.concat(delen).toString()
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  try {
    if (url.pathname === '/.auth/login/aad') {
      if (req.method === 'POST') {
        const f = new URLSearchParams(await leesBody(req))
        const email = String(f.get('email') ?? '').trim().toLowerCase()
        const p = { identityProvider: 'aad', userId: email, userDetails: email, userRoles: ['anonymous', 'authenticated'], claims: [{ typ: 'name', val: f.get('naam') ?? '' }] }
        res.writeHead(302, { 'Set-Cookie': `dev_principal=${encodeURIComponent(Buffer.from(JSON.stringify(p)).toString('base64'))}; Path=/; HttpOnly; SameSite=Lax`, Location: f.get('terug') || '/' })
        return res.end()
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(loginPagina(url.searchParams.get('post_login_redirect_uri') ?? '/'))
    }
    if (url.pathname === '/.auth/logout') {
      res.writeHead(302, { 'Set-Cookie': 'dev_principal=; Path=/; Max-Age=0', Location: url.searchParams.get('post_logout_redirect_uri') ?? '/' })
      return res.end()
    }
    if (url.pathname === '/.auth/me') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ clientPrincipal: principal(req) }))
    }
    if (url.pathname.startsWith('/api/')) {
      const tekst = req.method === 'POST' ? await leesBody(req) : ''
      const headers = { ...req.headers }
      delete headers['x-ms-client-principal']             // zoals SWA: nooit van de bezoeker overnemen
      const p = principal(req)
      if (p) headers['x-ms-client-principal'] = Buffer.from(JSON.stringify(p)).toString('base64')
      let body = null
      if (tekst) { try { body = JSON.parse(tekst) } catch { res.writeHead(400); return res.end() } }
      const r = await handle({ method: req.method, path: url.pathname, headers, query: Object.fromEntries(url.searchParams), body })
      res.writeHead(r.status, r.headers)
      return res.end(r.body)
    }
    res.writeHead(404); res.end()
  } catch (e) {
    console.error(e); res.writeHead(500); res.end(String(e.message))
  }
}).listen(PORT, () => console.log(`API (${dbNaam}) op http://localhost:${PORT}`))
