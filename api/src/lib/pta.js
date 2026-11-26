// PTA-toetsen: de toetsen uit een PTA-PDF halen (Instellingen → PTA's).
//
// Het PTA komt uit het leerlingvolgsysteem en heeft per vak een vaste opbouw:
//   Studie:HAVO 5 SJTA   Vak:Nederlands
//   SE01  Schrijfvaardigheid
//   Moment: per 1 25-26        Weegfactor: 10
//   Tijdsduur: 100 min         Leerstof: (tekst in de rechterkolom)
//   Wijze van toetsing: Toets
//   Type toets: Toets
//   Herkansing: Nee
//   Examenstof: Eindtermen: C, D
//
//   pta_genereren({ p_document })            leest de PDF en geeft de toetsen terug (slaat niets op)
//   pta_opslaan({ p_document, p_toetsen })   bewaart de (gecontroleerde) lijst bij het document
//
// Bij opnieuw genereren blijven toetsen met dezelfde vaknaam en code
// dezelfde rij, zodat de koppeling met al geplande toetsen blijft bestaan.
import { params, selectRows, newId, nowIso, badRequest, forbidden, convertIn } from './db.js'
import { TABLES } from './schema.js'
import { deleteCascade } from './data.js'

// ── Vaknaam → vakafkorting zoals in de app (leerling.vakken) ───────────────
const VAKCODES = [
  [/^nederlands/, 'NE'], [/^engels/, 'EN'], [/^frans/, 'FA'], [/^duits/, 'DU'], [/^spaans/, 'SP'],
  [/^latijn/, 'LA'], [/^grieks/, 'GR'],
  [/^wiskunde\s*a\b/, 'WiA'], [/^wiskunde\s*b\b/, 'WiB'], [/^wiskunde\s*[cd]\b/, 'WI'], [/^wiskunde\b/, 'WI'],
  [/^natuurkunde/, 'NA'], [/^scheikunde/, 'SK'], [/^biologie/, 'BI'], [/^aardrijkskunde/, 'AK'],
  [/^geschiedenis/, 'GS'], [/^bedrijfseconomie|^m\s*&\s*o\b|^management/, 'BEC'], [/^economie/, 'EC'],
  [/^maatschappijwetenschappen|^maatschappijleer/, 'MA'], [/^filosofie/, 'FI'],
  [/^culturele\s+en\s+kunstzinnige|^ckv\b/, 'CKV'], [/^beeldende/, 'BV'], [/^muziek/, 'MU'],
  [/^lichamelijke\s+opvoeding|^lo\b/, 'LO'], [/^informatica/, 'INF'], [/^bsm\b|^bewegen,?\s+sport/, 'BSM'],
  [/^profielwerkstuk/, 'PWS'], [/^rekenen/, 'RE'],
]
export function vakCode(naam) {
  const n = String(naam ?? '').trim().toLowerCase()
  for (const [re, code] of VAKCODES) if (re.test(n)) return code
  return String(naam ?? '').trim().slice(0, 40)
}

// "26-27" uit "Schooljaar 2026 - 2027" of "2026/2027"
export function jaarKort(tekst) {
  const m = String(tekst ?? '').match(/(20\d{2})\s*[-/]\s*(20\d{2})/)
  return m ? `${m[1].slice(2)}-${m[2].slice(2)}` : null
}

// Moment "per 2 26-27" → { periode: 2, ditJaar }; "25-27" (meerdere jaren) telt mee als het dit jaar omvat
export function leesMoment(moment, jaar) {
  const t = String(moment ?? '')
  const per = t.match(/per(?:iode)?\s*(\d)(?![\d,])/i)   // "per 1,2,3" → geen enkele periode
  const jaren = [...t.matchAll(/(\d{2})\s*-\s*(\d{2})/g)].map(m => [Number(m[1]), Number(m[2])])
  let ditJaar = true
  if (jaar && jaren.length) {
    const [a, b] = jaar.split('-').map(Number)
    ditJaar = jaren.some(([van, tot]) => van <= a && tot >= b)
  }
  return { periode: per ? Number(per[1]) : null, ditJaar }
}

// "100 min" → 100; "20 uur p.p." / "nvt" → null (geen toetsmoment met een vaste duur)
export function leesDuur(tekst) {
  const m = String(tekst ?? '').match(/(\d{1,3})\s*min/i)
  return m ? Number(m[1]) : null
}

// ── PDF → regels met tekstblokjes { x, s } ─────────────────────────────────
export async function pdfRegels(data) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data: new Uint8Array(data), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise
  const paginas = []
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent()
    const items = tc.items.filter(it => it.str && it.str.trim())
      .map(it => ({ x: it.transform[4], y: it.transform[5], s: it.str.replace(/\s+/g, ' ').trim() }))
      .sort((a, b) => b.y - a.y || a.x - b.x)
    const regels = []
    for (const it of items) {
      const r = regels[regels.length - 1]
      if (r && Math.abs(r.y - it.y) <= 1) r.items.push(it)
      else regels.push({ y: it.y, items: [it] })
    }
    regels.forEach(r => r.items.sort((a, b) => a.x - b.x))
    paginas.push(regels)
  }
  await doc.destroy()
  return paginas
}

// ── Regels → toetsen ───────────────────────────────────────────────────────
const LABELS = {
  'moment:': 'moment', 'weegfactor:': 'weging', 'tijdsduur:': 'duur', 'leerstof:': 'leerstof',
  'wijze van toetsing:': 'wijze', 'type toets:': 'soort', 'herkansing:': 'herkansing',
  'examenstof:': 'examenstof', 'eindtermen:': 'eindtermen',
}
const RUIS = /^(þ|¨|o|x|verplicht se|wordt ook getoetst in ce|bepaald door bevoegd gezag)$/i
const CODE = /^[A-Z]{1,4}\s?\d{1,3}[A-Za-z]?$/

export function leesPta(paginas, { jaar: jaarStandaard = null } = {}) {
  let jaar = null, studie = null, vak = null, huidig = null, rechts = 270
  const toetsen = []

  const sluit = () => {
    if (huidig) toetsen.push(huidig)
    huidig = null
  }

  for (const regels of paginas) {
    for (const { items } of regels) {
      const tekst = items.map(i => i.s).join(' ')
      if (!jaar && /schooljaar/i.test(tekst)) jaar = jaarKort(tekst)

      // Kop van elke pagina: Studie:... Vak:...
      const vakItem = items.find(i => /^vak\s*:/i.test(i.s))
      if (vakItem) {
        const st = items.find(i => /^studie\s*:/i.test(i.s))
        if (st) studie = st.s.replace(/^studie\s*:\s*/i, '').trim() || studie
        let naam = vakItem.s.replace(/^vak\s*:\s*/i, '').trim()
        if (!naam) naam = items.filter(i => i.x > vakItem.x).map(i => i.s).join(' ').trim()
        if (naam !== vak) { sluit(); vak = naam }
        continue
      }
      if (/^programma van toetsing/i.test(tekst) || /^\d{1,3}$/.test(tekst)) continue

      // Begin van een toets: code links, titel erachter
      const [eerste, ...rest] = items
      if (vak && CODE.test(eerste.s) && rest.length && !LABELS[rest[0].s.toLowerCase()]) {
        sluit()
        huidig = {
          vak_naam: vak, vak: vakCode(vak), code: eerste.s.replace(/\s+/g, ''),
          omschrijving: rest.filter(i => i.x < rechts).map(i => i.s).join(' '),
          moment: '', weging: null, duur_tekst: '', wijze: '', soort: '', herkansing: '', leerstof: [], eindtermen: '',
          _eindtermenNa: false,
        }
        continue
      }
      if (!huidig) continue

      // Velden met een label; tekst in de rechterkolom hoort bij Leerstof
      let veld = null
      let labelOpRegel = false
      for (const it of items) {
        const l = LABELS[it.s.toLowerCase()]
        if (l) {
          labelOpRegel = true
          veld = l
          if (l === 'leerstof' || l === 'weging') rechts = Math.max(240, Math.min(rechts, it.x + 20))
          if (l === 'eindtermen') huidig._eindtermenNa = true
          continue
        }
        if (RUIS.test(it.s)) continue
        if (veld === 'weging' && huidig.weging == null) {
          const n = Number(it.s.replace(',', '.'))
          huidig.weging = Number.isFinite(n) ? n : null
          veld = null
          continue
        }
        if (it.x >= rechts && veld !== 'eindtermen') { huidig.leerstof.push(it.s); continue }
        if (veld && veld !== 'leerstof' && veld !== 'examenstof' && veld !== 'eindtermen' && veld !== 'weging') {
          const k = veld === 'duur' ? 'duur_tekst' : veld
          huidig[k] = `${huidig[k]} ${it.s}`.trim()
          continue
        }
        if (veld === 'eindtermen' && !huidig.eindtermen) { huidig.eindtermen = it.s; continue }
        // Regel zonder label: de eindtermen staan op de regel onder "Eindtermen:"
        if (!labelOpRegel && huidig._eindtermenNa && !huidig.eindtermen && it.x > 100 && it.x < rechts) { huidig.eindtermen = it.s; continue }
        // Een lange titel loopt door op de volgende regel (vóór Moment)
        if (!labelOpRegel && !huidig.moment && it.x > 60 && it.x < rechts) huidig.omschrijving = `${huidig.omschrijving} ${it.s}`.trim()
      }
    }
  }
  sluit()

  const jaarGebruikt = jaar ?? jaarStandaard
  return {
    schooljaar: jaarGebruikt, studie,
    toetsen: toetsen.map((t, i) => {
      const { periode, ditJaar } = leesMoment(t.moment, jaarGebruikt)
      return {
        vak: t.vak, vak_naam: t.vak_naam.slice(0, 120), code: t.code.slice(0, 20),
        omschrijving: t.omschrijving.slice(0, 400), moment: t.moment.slice(0, 60) || null,
        periode, dit_jaar: ditJaar, weging: t.weging,
        duur_minuten: leesDuur(t.duur_tekst), duur_tekst: t.duur_tekst.slice(0, 60) || null,
        wijze: t.wijze.slice(0, 120) || null, soort: t.soort.slice(0, 60) || null,
        herkansbaar: /^ja/i.test(t.herkansing) ? true : /^nee/i.test(t.herkansing) ? false : null,
        leerstof: t.leerstof.join(' ').replace(/\s+/g, ' ').trim().slice(0, 2000) || null,
        eindtermen: t.eindtermen.slice(0, 200) || null,
        volgorde: i,
      }
    }),
  }
}

// ── Serverfuncties ─────────────────────────────────────────────────────────
async function document(ctx, id) {
  if (ctx.anon || !ctx.heeftRecht?.('instellingen')) throw forbidden()
  if (!id) throw badRequest('Kies een PTA.')
  const db = ctx.db, q = db.q, P = params()
  const [d] = (await db.query(`SELECT ${q('id')} AS id, ${q('leerjaar')} AS leerjaar, ${q('inhoud')} AS inhoud FROM ${q('pta_documenten')} WHERE ${q('id')} = ${P.add(String(id).toLowerCase())} AND ${q('school_id')} = ${P.add(ctx.school)}`, P.values)).rows
  if (!d) throw Object.assign(new Error('Dit PTA bestaat niet (meer).'), { status: 404 })
  return d
}

async function huidigJaarKort(ctx) {
  const q = ctx.db.q, P = params()
  const jaren = await selectRows(ctx.db, 'school_years', `SELECT * FROM ${q('school_years')} WHERE ${q('school_id')} = ${P.add(ctx.school)}`, P)
  const j = jaren.find(y => y.huidig) ?? jaren.sort((a, b) => String(b.year_from).localeCompare(String(a.year_from)))[0]
  return jaarKort(j?.label) ?? (j?.year_from && j?.year_to ? `${j.year_from.slice(2, 4)}-${j.year_to.slice(2, 4)}` : null)
}

export async function pta_genereren(ctx, { p_document }) {
  const d = await document(ctx, p_document)
  let paginas
  try {
    paginas = await pdfRegels(d.inhoud)
  } catch (e) {
    throw badRequest(`De PDF kon niet worden gelezen (${e.message}).`)
  }
  const res = leesPta(paginas, { jaar: await huidigJaarKort(ctx) })
  if (!res.toetsen.length) {
    const heeftTekst = paginas.some(p => p.length)
    throw badRequest(heeftTekst
      ? 'In dit PTA zijn geen toetsen herkend. De app verwacht per toets een code (zoals SE01) met daaronder Moment, Weegfactor, Tijdsduur en Type toets.'
      : 'Deze PDF bevat geen leesbare tekst (waarschijnlijk een scan). Gebruik de PDF-export uit het leerlingvolgsysteem.')
  }
  return { leerjaar: d.leerjaar, ...res }
}

const VELDEN = ['vak', 'vak_naam', 'code', 'omschrijving', 'moment', 'periode', 'dit_jaar', 'weging', 'duur_minuten',
  'duur_tekst', 'wijze', 'soort', 'herkansbaar', 'leerstof', 'eindtermen', 'volgorde']

export async function pta_opslaan(ctx, { p_document, p_toetsen }) {
  const d = await document(ctx, p_document)
  if (!Array.isArray(p_toetsen)) throw badRequest('Geen toetsen om op te slaan.')
  if (p_toetsen.length > 1000) throw badRequest('Te veel toetsen in één PTA.')
  const schoon = p_toetsen.map((t, i) => {
    const r = Object.fromEntries(VELDEN.map(k => [k, t?.[k] ?? null]))
    r.vak = String(r.vak ?? '').trim().slice(0, 40)
    r.code = String(r.code ?? '').trim().slice(0, 20)
    if (!r.vak || !r.code) throw badRequest(`Toets ${i + 1} heeft geen vak of code.`)
    r.dit_jaar = r.dit_jaar !== false
    r.volgorde = i
    for (const k of ['periode', 'duur_minuten']) r[k] = r[k] == null || r[k] === '' ? null : Math.round(Number(r[k])) || null
    r.weging = r.weging == null || r.weging === '' || !Number.isFinite(Number(r.weging)) ? null : Number(r.weging)
    return r
  })

  const naarDb = (db, k, v) => convertIn(TABLES.pta_toetsen.cols[k].type, v, db.dialect)
  // Zelfde vak (naam uit het PTA) en code = dezelfde toets, ook als de afkorting is aangepast
  const sleutel = (r) => `${String(r.vak_naam || r.vak).toLowerCase()}|${String(r.code).toLowerCase()}`
  return ctx.db.tx(async (db) => {
    const q = db.q, P = params()
    const bestaand = await selectRows(db, 'pta_toetsen', `SELECT * FROM ${q('pta_toetsen')} WHERE ${q('document_id')} = ${P.add(d.id)}`, P)
    const perSleutel = new Map(bestaand.map(r => [sleutel(r), r]))
    const gebruikt = new Set()
    let nieuw = 0, bijgewerkt = 0
    for (const r of schoon) {
      const oud = perSleutel.get(sleutel(r))
      if (oud && !gebruikt.has(oud.id)) {
        gebruikt.add(oud.id)
        const U = params()
        await db.query(`UPDATE ${q('pta_toetsen')} SET ${VELDEN.map(k => `${q(k)} = ${U.add(naarDb(db, k, r[k]))}`).join(', ')} WHERE ${q('id')} = ${U.add(oud.id)}`, U.values)
        bijgewerkt++
      } else {
        const I = params()
        const vals = { id: newId(), school_id: ctx.school, document_id: d.id, leerjaar: d.leerjaar, ...r, created_at: nowIso() }
        const keys = Object.keys(vals)
        await db.query(`INSERT INTO ${q('pta_toetsen')} (${keys.map(q).join(', ')}) VALUES (${keys.map(k => I.add(naarDb(db, k, vals[k]))).join(', ')})`, I.values)
        nieuw++
      }
    }
    const weg = bestaand.filter(r => !gebruikt.has(r.id))
    await deleteCascade(db, 'pta_toetsen', weg)
    return { nieuw, bijgewerkt, verwijderd: weg.length }
  })
}
