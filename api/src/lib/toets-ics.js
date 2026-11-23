// Opbouw van de toetsmail en de agenda-afspraak. Los van de database en de
// mailserver, zodat dit apart te testen is.

// Begintijd per uur, gelijk aan src/lib/slots.js in de webapp.
const BEGINTIJD = {
  mr1: "0:00", mr2: "1:00", mr3: "2:00", mr4: "3:00", mr5: "4:00", mr6: "5:00", mr7: "6:00", mr8: "7:00", mr9: "8:00",
  u1: "8:25", u2: "8:55", u3: "9:40", u4: "10:25", u5: "11:30", u6: "12:15", u7: "13:30", u8: "14:15", u9: "15:00", u10: "15:45",
  ev1: "16:30", ev2: "17:00", ev3: "18:00", ev4: "19:00", ev5: "20:00", ev6: "21:00", ev7: "22:00", ev8: "23:00",
};


// Leest vak, onderwerp en duur uit de vaste opmerking in de planner:
// "Toets WiA – Hoofdstuk 3 (50 min)" of "(75 min, PTA)" (zie src/lib/toets.js).
export function leesToetsNotitie(note) {
  const m = /^Toets (.+?)(?: – (.*))? \((\d{1,3}) min(, PTA)?\)$/.exec(note ?? "");
  return m ? { vak: m[1], onderwerp: m[2] ?? "", minuten: Number(m[3]), pta: !!m[4] } : null;
}

// Begin en einde als lokale tijd (Europe/Amsterdam), zonder tijdzone-omrekening.
export function tijden(t) {
  const begin = t.begin ?? BEGINTIJD[t.slotId];
  if (!begin) return null;
  const [j, m, d] = t.datum.split("-").map(Number);
  const [u, min] = begin.split(":").map(Number);
  // Rekenen in UTC als "kale" klok: zo verschuift er niets door zomertijd
  const start = new Date(Date.UTC(j, m - 1, d, u, min));
  const eind = new Date(start.getTime() + t.minuten * 60000);
  return { start, eind };
}

const p2 = (n) => String(n).padStart(2, "0");
// 20261014T094000
const kaal = (d) =>
  `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}00`;
// 2026-10-14T09:40:00
const iso = (d) =>
  `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:00`;
const klok = (d) => `${d.getUTCHours()}:${p2(d.getUTCMinutes())}`;

const DAGEN = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
// "woensdag 14 oktober 2026"
export const datumVoluit = (d) =>
  `${DAGEN[d.getUTCDay()]} ${d.getUTCDate()} ${MAANDEN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

// "Toets WiA" of "PTA-toets WiA"; zonder vak alleen "Toets"
export const titel = (t) => `${t.pta ? "PTA-toets" : "Toets"} ${t.vak}`.trim();

function omschrijving(t) {
  return [
    `Leerling: ${t.leerling}`,
    t.vak ? `Vak: ${t.vak}` : null,
    t.onderwerp ? `Onderwerp: ${t.onderwerp}` : null,
    `Duur: ${t.minuten} minuten`,
    t.pta ? "Dit is een PTA-toets." : null,
  ].filter((r) => r !== null).join("\n");
}

// Tekst in een agendabestand: \ ; , en regeleinden moeten worden gemarkeerd
const icsTekst = (s) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// Regels langer dan 75 bytes worden afgebroken en vervolgd met een spatie
function vouw(regel) {
  const bytes = new TextEncoder().encode(regel);
  if (bytes.length <= 75) return regel;
  const delen = [];
  let huidig = "";
  let lengte = 0;
  for (const teken of regel) {
    const n = new TextEncoder().encode(teken).length;
    if (lengte + n > (delen.length === 0 ? 75 : 74)) {
      delen.push(huidig);
      huidig = "";
      lengte = 0;
    }
    huidig += teken;
    lengte += n;
  }
  delen.push(huidig);
  return delen.join("\r\n ");
}

// Agendabestand (.ics) dat Apple Agenda, Google Agenda en Outlook kunnen openen.
// METHOD:PUBLISH: een afspraak om toe te voegen, zonder verzoek om te
// accepteren (er gaan dus geen antwoorden naar noreply@). Het vaste UID zorgt
// ervoor dat een gewijzigde toets de oude afspraak bijwerkt in plaats van een
// tweede toe te voegen.
export function agendaBestand(t, nu = new Date()) {
  const tijd = tijden(t);
  if (!tijd) return null;
  const stempel = nu.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const regels = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Weekplanning//NL",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE",
    "TZID:Europe/Amsterdam",
    "BEGIN:DAYLIGHT",
    "DTSTART:19700329T020000",
    "TZOFFSETFROM:+0100",
    "TZOFFSETTO:+0200",
    "TZNAME:CEST",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "DTSTART:19701025T030000",
    "TZOFFSETFROM:+0200",
    "TZOFFSETTO:+0100",
    "TZNAME:CET",
    "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    `UID:${t.uid}`,
    `DTSTAMP:${stempel}`,
    `SEQUENCE:${Math.floor(nu.getTime() / 1000)}`,
    `DTSTART;TZID=Europe/Amsterdam:${kaal(tijd.start)}`,
    `DTEND;TZID=Europe/Amsterdam:${kaal(tijd.eind)}`,
    `SUMMARY:${icsTekst(`${titel(t)} – ${t.leerling}`)}`,
    `DESCRIPTION:${icsTekst(omschrijving(t))}`,
    t.school ? `LOCATION:${icsTekst(t.school)}` : null,
    "STATUS:CONFIRMED",
    "TRANSP:OPAQUE",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsTekst(titel(t))}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter((r) => r !== null);
  return regels.map(vouw).join("\r\n") + "\r\n";
}

// Links waarmee de afspraak met één klik in Google Agenda of Outlook komt
export function agendaLinks(t) {
  const tijd = tijden(t);
  if (!tijd) return null;
  const naam = `${titel(t)} – ${t.leerling}`;
  const google = "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: naam, details: omschrijving(t), location: t.school,
    dates: `${kaal(tijd.start)}/${kaal(tijd.eind)}`, ctz: "Europe/Amsterdam",
  });
  const outlook = "https://outlook.office.com/calendar/0/deeplink/compose?" + new URLSearchParams({
    path: "/calendar/action/compose", rru: "addevent", subject: naam, body: omschrijving(t), location: t.school,
    startdt: iso(tijd.start), enddt: iso(tijd.eind),
  });
  return { google, outlook };
}

const esc = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));


// Onderwerp, tekst en opmaak van de mail voor één ontvanger
// metAfspraak: of de agenda-afspraak (links en bijlage toets.ics) meegaat
export function mail(t, aan, metAfspraak = true) {
  const tijd = tijden(t);
  const links = agendaLinks(t);
  const wanneer = `${datumVoluit(tijd.start)}, ${klok(tijd.start)}–${klok(tijd.eind)}`;
  const duur = `${t.minuten} minuten`;
  const voornaam = aan.naam.trim().split(/\s+/)[0] || "";
  const aanhef = aan.soort === "leerling" ? `Hoi ${voornaam || t.leerling.split(/\s+/)[0]},` : `Beste ${voornaam || "collega"},`;
  const inleiding = aan.soort === "leerling"
    ? "Er is een toets voor je ingepland."
    : `Voor ${t.leerling} is een toets ingepland.`;

  const rijen = [
    ...(aan.soort === "docent" ? [["Leerling", t.leerling]] : []),
    ...(t.vak ? [["Vak", t.vak]] : []),
    ...(t.onderwerp ? [["Onderwerp", t.onderwerp]] : []),
    ["Wanneer", wanneer],
    ["Duur", duur],
    ...(t.pta ? [["Soort", "PTA-toets"]] : []),
    ...(t.school ? [["School", t.school]] : []),
  ];

  const subject = `${titel(t)} – ${aan.soort === "docent" ? `${t.leerling} – ` : ""}${datumVoluit(tijd.start)}`
    .replace(/[\r\n]+/g, " ");

  const text = [
    aanhef, "", inleiding, "",
    ...rijen.map(([k, v]) => `${k}: ${v}`), "",
    ...(metAfspraak ? [
      "Zet de toets in je agenda:",
      `- Google Agenda: ${links.google}`,
      `- Outlook: ${links.outlook}`,
      "- Apple Agenda of een andere agenda: open de bijlage toets.ics", "",
    ] : []),
    "Dit is een automatisch bericht van de weekplanning; je kunt hier niet op antwoorden.",
  ].join("\n");

  const knop = (href, label) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;background:#C85A00;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px">${label}</a>`;

  const html = `<!doctype html><html lang="nl"><body style="margin:0;padding:24px 12px;background:#F5F2EE;font-family:Arial,Helvetica,sans-serif;color:#1A1A1A">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #E0DAD3;border-radius:14px;padding:24px">
<p style="margin:0 0 12px;font-size:15px">${esc(aanhef)}</p>
<p style="margin:0 0 16px;font-size:15px">${esc(inleiding)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;background:#FFF3CD;border-left:4px solid #FFC107;border-radius:8px">
${rijen.map(([k, v]) => `<tr><td style="padding:7px 12px;font-size:13px;color:#856404;font-weight:700;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:7px 12px 7px 0;font-size:14px;color:#1A1A1A">${esc(v)}</td></tr>`).join("\n")}
</table>
${metAfspraak ? `<p style="margin:20px 0 10px;font-size:14px;font-weight:700">Zet de toets in je agenda</p>
<p style="margin:0">${knop(links.google, "Google Agenda")}${knop(links.outlook, "Outlook")}</p>
<p style="margin:4px 0 0;font-size:13px;color:#666666">Apple Agenda of een andere agenda: open de bijlage <b>toets.ics</b>.</p>` : ""}
<p style="margin:20px 0 0;font-size:12px;color:#888888">Dit is een automatisch bericht van de weekplanning; je kunt hier niet op antwoorden.</p>
</div></body></html>`;

  return { subject, text, html };
}
