// Mail versturen en Outlook-uitnodigingen maken.
//
// Via Microsoft Graph (aanbevolen voor een M365-school), met een
// app-registratie en client secret (app-instellingen):
//   GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET
//   MAIL_FROM            postvak waaruit wordt gemaild, bv. planner@school.nl
//   (Application-recht Mail.Send; voor uitnodigingen ook Calendars.ReadWrite)
// Of via SMTP: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM
const masker = (a) => String(a).replace(/^(.).*(@.*)$/, '$1***$2')

let _token = null
async function graphToken() {
  if (_token && _token.exp > Date.now() + 60e3) return _token.value
  const { GRAPH_TENANT_ID: t, GRAPH_CLIENT_ID: id, GRAPH_CLIENT_SECRET: secret } = process.env
  if (!t || !id || !secret) return null
  const res = await fetch(`https://login.microsoftonline.com/${t}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  })
  if (!res.ok) { console.error('Graph-token mislukt:', res.status, await res.text()); return null }
  const j = await res.json()
  _token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 }
  return _token.value
}

export const graphIngesteld = () => !!(process.env.GRAPH_CLIENT_ID && process.env.MAIL_FROM)
export const mailIngesteld = () => graphIngesteld() || !!process.env.SMTP_HOST

// { to, subject, text, html, ics } → true als het is gelukt
export async function verstuur(b) {
  const from = process.env.MAIL_FROM
  const token = await graphToken()
  if (token && from) {
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          subject: b.subject,
          body: { contentType: 'HTML', content: b.html },
          toRecipients: [{ emailAddress: { address: b.to } }],
          attachments: b.ics ? [{
            '@odata.type': '#microsoft.graph.fileAttachment', name: 'toets.ics',
            contentType: 'text/calendar', contentBytes: Buffer.from(b.ics).toString('base64'),
          }] : [],
        },
        saveToSentItems: false,
      }),
    })
    if (!res.ok) { console.error(`Graph-mail mislukt voor ${masker(b.to)}:`, res.status, (await res.text()).slice(0, 300)); return false }
    return true
  }
  if (process.env.SMTP_HOST) {
    const nodemailer = (await import('nodemailer')).default
    const port = Number(process.env.SMTP_PORT ?? 587)
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
    try {
      const info = await transport.sendMail({
        from: from ?? process.env.SMTP_USER, to: b.to, subject: b.subject, text: b.text, html: b.html,
        attachments: b.ics ? [{ filename: 'toets.ics', content: b.ics, contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }] : [],
      })
      return !info.rejected?.length
    } catch (e) { console.error('SMTP-fout:', e.message); return false }
  }
  console.error('Geen mailinstellingen: stel GRAPH_* + MAIL_FROM of SMTP_HOST in.')
  return false
}

// Echte Outlook-afspraak in de agenda van MAIL_FROM, met de ontvangers als
// genodigden (zij krijgen Accepteren/Weigeren). Vereist Calendars.ReadWrite (Application).
// Geeft de id van de afspraak terug, of null.
export async function uitnodiging({ subject, html, start, eind, locatie, genodigden, uid }) {
  const from = process.env.MAIL_FROM
  const token = await graphToken()
  if (!token || !from) return null
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/events`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'outlook.timezone="Europe/Amsterdam"' },
    body: JSON.stringify({
      subject,
      body: { contentType: 'HTML', content: html },
      start: { dateTime: start, timeZone: 'Europe/Amsterdam' },
      end: { dateTime: eind, timeZone: 'Europe/Amsterdam' },
      location: locatie ? { displayName: locatie } : undefined,
      attendees: genodigden.map(g => ({ emailAddress: { address: g.email, name: g.naam || g.email }, type: 'required' })),
      transactionId: uid,
      isReminderOn: true, reminderMinutesBeforeStart: 1440,
      allowNewTimeProposals: false,
    }),
  })
  if (!res.ok) { console.error('Uitnodiging mislukt:', res.status, (await res.text()).slice(0, 300)); return null }
  return (await res.json()).id ?? null
}
