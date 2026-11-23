// POST /api/toets-mail — mailt een ingeplande toets naar de leerling en een
// docent. Vervangt de Supabase-functie toets-mail.
//
// { studentId, datum: 'YYYY-MM-DD', slotId: 'u3', docentEmail?, afspraak?: boolean, uitnodiging?: boolean }
// afspraak = false: alleen de mail, zonder agendabestand.
// uitnodiging = true: een echte Outlook-afspraak met Accepteren/Weigeren
// (alleen met Graph en het recht Calendars.ReadWrite); lukt dat niet, dan de mail met .ics.
import { params, selectRows, badRequest, forbidden } from './db.js'
import { checkLeerlingen } from './auth.js'
import { agendaBestand, leesToetsNotitie, mail, tijden, titel } from './toets-ics.js'
import { verstuur, uitnodiging, mailIngesteld } from './mail.js'
import { rechtenKaart, usersVanSchool, naamVan } from './rpc.js'

const p2 = (n) => String(n).padStart(2, '0')
const isoKaal = (d) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:00`

export async function handleToetsMail(ctx, body) {
  if (ctx.anon || !ctx.user) throw Object.assign(new Error('Niet ingelogd.'), { status: 401 })
  const studentId = String(body?.studentId ?? '').toLowerCase()
  const datum = String(body?.datum ?? '')
  const slotId = String(body?.slotId ?? '')
  const docentEmail = String(body?.docentEmail ?? '').trim().toLowerCase()
  const metAfspraak = body?.afspraak !== false
  if (!/^[0-9a-f-]{36}$/.test(studentId) || !/^\d{4}-\d{2}-\d{2}$/.test(datum) || !/^(u|mr|ev)\d{1,2}$/.test(slotId)) {
    throw badRequest('Ongeldige aanvraag.')
  }
  if (!(ctx.isAdmin || ['coordinator', 'coach'].includes(ctx.role) || ctx.heeftRecht('planner_bewerken'))) {
    throw forbidden('Je mag voor deze leerling geen toetsmail versturen.')
  }
  await checkLeerlingen(ctx, [studentId])
  if (!mailIngesteld()) return { ok: false, verstuurd: [], overgeslagen: [], error: 'Mailen is nog niet ingesteld (zie de handleiding: GRAPH_* of SMTP_*).' }

  const db = ctx.db, q = db.q
  let P = params()
  const [leerling] = await selectRows(db, 'students', `SELECT * FROM ${q('students')} WHERE ${q('id')} = ${P.add(studentId)}`, P)
  if (!leerling) throw Object.assign(new Error('Leerling niet gevonden.'), { status: 404 })
  P = params()
  const [regel] = await selectRows(db, 'schedule_entries', `SELECT * FROM ${q('schedule_entries')} WHERE ${q('student_id')} = ${P.add(studentId)} AND ${q('date')} = ${P.add(datum)} AND ${q('slot_id')} = ${P.add(slotId)}`, P)
  if (!regel || regel.color !== 'yellow') throw Object.assign(new Error('Op dit uur staat geen toets.'), { status: 404 })
  const gelezen = leesToetsNotitie(regel.note)
  P = params()
  const [school] = (await db.query(`SELECT ${q('name')} AS name FROM ${q('organizations')} WHERE ${q('id')} = ${P.add(ctx.school)}`, P.values)).rows

  const toets = {
    leerling: leerling.name,
    vak: gelezen?.vak ?? '',
    onderwerp: gelezen?.onderwerp ?? (gelezen ? '' : String(regel.note ?? '')),
    minuten: regel.toets_minuten ?? gelezen?.minuten ?? 50,
    pta: gelezen?.pta ?? false,
    datum, slotId,
    begin: regel.toets_begin ? String(regel.toets_begin).slice(0, 5) : null,
    school: school?.name ?? '',
    uid: `toets-${studentId}-${datum}-${slotId}@weekplanning`,
  }
  const bestand = agendaBestand(toets)
  if (!bestand) throw badRequest('Onbekend uur.')

  const ontvangers = []
  const overgeslagen = []
  let leerlingMail = leerling.email
  if (leerling.user_id) {
    P = params()
    const [u] = await selectRows(db, 'users', `SELECT * FROM ${q('users')} WHERE ${q('id')} = ${P.add(leerling.user_id)}`, P)
    leerlingMail = u?.email ?? leerlingMail
  }
  if (leerlingMail) ontvangers.push({ email: leerlingMail, naam: leerling.name, soort: 'leerling' })
  else overgeslagen.push(`${leerling.name} heeft geen e-mailadres`)

  if (docentEmail) {
    // Alleen medewerkers van deze school, zodat niet naar willekeurige adressen gemaild kan worden
    const kaart = await rechtenKaart(ctx)
    const users = await usersVanSchool(ctx)
    const docent = [...users.values()].find(u => u.email === docentEmail && ['docent', 'coach', 'coordinator', 'admin'].includes(kaart.get(u.id)?.role))
    if (docent) ontvangers.push({ email: docent.email, naam: naamVan(docent), soort: 'docent' })
    else overgeslagen.push('de gekozen docent hoort niet bij deze school')
  }
  if (!ontvangers.length) return { ok: false, verstuurd: [], overgeslagen, error: 'Er is niemand om te mailen.' }

  // Echte Outlook-uitnodiging?
  if (body?.uitnodiging && metAfspraak) {
    const tijd = tijden(toets)
    const m = mail(toets, ontvangers.find(o => o.soort === 'docent') ?? ontvangers[0], false)
    const id = await uitnodiging({
      subject: `${titel(toets)} – ${toets.leerling}`,
      html: m.html,
      start: isoKaal(tijd.start), eind: isoKaal(tijd.eind),
      locatie: toets.school,
      genodigden: ontvangers,
      uid: `${toets.uid}-${Date.now()}`,
    })
    if (id) return { ok: true, uitnodiging: true, verstuurd: ontvangers.map(o => o.naam || o.email), overgeslagen }
    overgeslagen.push('de Outlook-uitnodiging lukte niet; er is een mail met agendabestand verstuurd')
  }

  const verstuurd = []
  for (const aan of ontvangers) {
    const m = mail(toets, aan, metAfspraak)
    const gelukt = await verstuur({ to: aan.email, subject: m.subject, text: m.text, html: m.html, ics: metAfspraak ? bestand : null })
    if (gelukt) verstuurd.push(aan.soort === 'leerling' ? aan.naam : (aan.naam || aan.email))
    else overgeslagen.push(`mail naar ${aan.naam || aan.email} is niet verstuurd`)
  }
  return { ok: verstuurd.length === ontvangers.length, verstuurd, overgeslagen }
}
