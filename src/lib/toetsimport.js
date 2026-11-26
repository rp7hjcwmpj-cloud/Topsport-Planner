// Toetsrooster uit Excel lezen (overgezet uit de weekplanning-app).
// Twee vormen worden herkend:
//  - een lijst met één toets per rij (kolommen als Klas, Vak, Datum, Dag, Start, Einde …)
//  - het blokkenschema van een toetsweek (per dag een blok met de klassen als
//    kolommen, tijden in de rijen en het vak in de cel)
// Pure functies: geen database, zodat dit los te testen is.
import { SCHOOL_SLOTS } from './slots'

const LESSEN = SCHOOL_SLOTS.filter(s => s.kind === 'lesson')

const TOETS_KOPPEN = {
  klas: ['klas', 'klassen', 'groep', 'groepen', 'class', 'klasgroep', 'lesgroep', 'stamklas'],
  vak: ['vak', 'vakken', 'vakcode', 'subject', 'onderdeel', 'vakonderdeel', 'toetsvak'],
  datum: ['datum', 'date', 'toetsdatum', 'datumtoets', 'dagdatum'],
  dag: ['dag', 'weekdag', 'day'],
  start: ['start', 'starttijd', 'begin', 'begintijd', 'aanvang', 'aanvangstijd', 'van', 'vanaf', 'tijdstip', 'tijd', 'time', 'tijden'],
  eind: ['eind', 'einde', 'eindtijd', 'tot', 'totenmet', 'tm', 'einduur', 'eindetijd'],
  duur: ['duur', 'tijdsduur', 'minuten', 'lengte', 'toetsduur', 'duurmin', 'duurinminuten'],
  lesuur: ['lesuur', 'uur', 'blok', 'lesblok'],
  lokaal: ['lokaal', 'lokalen', 'zaal', 'ruimte', 'room', 'locatie'],
  onderwerp: ['onderwerp', 'omschrijving', 'stof', 'toetsstof', 'inhoud', 'beschrijving', 'toets', 'opmerking', 'opmerkingen', 'notitie'],
}
const MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const WEEKDAGEN = { ma: 0, maandag: 0, di: 1, dinsdag: 1, wo: 2, woensdag: 2, do: 3, donderdag: 3, vr: 4, vrijdag: 4, za: 5, zaterdag: 5, zo: 6, zondag: 6 }

const p2 = (n) => String(n).padStart(2, '0')
export const kopNorm = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
export const normVak = (v) => String(v ?? '').toLowerCase().replace(/[\s/\-.]/g, '')
const parseTijd = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0) }
const fmtMin = (m) => `${p2(Math.floor(m / 60))}:${p2(m % 60)}`
const toDS = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
export const isGeldigeDatum = (ds) => /^\d{4}-\d{2}-\d{2}$/.test(ds) && !isNaN(new Date(`${ds}T12:00:00`))

function detecteerKolommen(koppen) {
  const kandidaten = []
  koppen.forEach((h, i) => {
    const n = kopNorm(h)
    if (!n) return
    Object.entries(TOETS_KOPPEN).forEach(([veld, lijst]) => {
      let score = 0
      lijst.forEach(a => {
        if (n === a) score = Math.max(score, 3)
        else if (a.length >= 4 && n.startsWith(a)) score = Math.max(score, 2)
        else if (a.length >= 4 && n.includes(a)) score = Math.max(score, 1)
      })
      if (score) kandidaten.push({ veld, i, score })
    })
  })
  kandidaten.sort((x, y) => y.score - x.score)
  const map = {}, bezet = new Set()
  kandidaten.forEach(k => { if (map[k.veld] === undefined && !bezet.has(k.i)) { map[k.veld] = k.i; bezet.add(k.i) } })
  return map
}

// Jaar bij een datum zonder jaartal: binnen het schooljaar, anders het dichtst bij vandaag
function raadJaar(dag, maand, schooljaarVan) {
  const van = schooljaarVan ? new Date(schooljaarVan) : null
  if (van && !isNaN(van)) { const j = van.getFullYear(); return (maand - 1) >= van.getMonth() ? j : j + 1 }
  const nu = new Date(), j = nu.getFullYear()
  return [j - 1, j, j + 1].map(y => ({ y, d: Math.abs(new Date(y, maand - 1, dag) - nu) })).sort((a, b) => a.d - b.d)[0].y
}

function parseTijdBereik(raw) {
  const m = String(raw ?? '').match(/(\d{1,2})[:.](\d{2})\s*(?:-|–|—|tot|t\/m)\s*(\d{1,2})[:.](\d{2})/i)
  if (!m) return null
  const f = (h, mm) => `${p2(parseInt(h))}:${mm}`
  return { start: f(m[1], m[2]), eind: f(m[3], m[4]) }
}

export function parseDatum(raw, schooljaarVan) {
  if (!raw && raw !== 0) return ''
  if (typeof raw === 'number') {
    if (raw < 20000 || raw > 80000) return ''
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(raw) * 864e5)
    return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`
  }
  if (raw instanceof Date) return toDS(new Date(raw.getTime() + 12 * 3600e3))
  const s = String(raw).trim().toLowerCase()
  let m
  if ((m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${p2(m[2])}-${p2(m[3])}`
  if ((m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${p2(m[2])}-${p2(m[1])}`
  }
  if ((m = s.match(/(\d{1,2})\s+([a-z]{3,})\.?(?:\s+(\d{4}))?/))) {
    const mi = MAANDEN.findIndex(x => m[2].startsWith(x) || (x === 'mrt' && m[2].startsWith('maa')))
    if (mi >= 0) { const y = m[3] || raadJaar(+m[1], mi + 1, schooljaarVan); return `${y}-${p2(mi + 1)}-${p2(m[1])}` }
  }
  if ((m = s.match(/^(?:[a-z]+\s+)?(\d{1,2})[-/](\d{1,2})$/))) return `${raadJaar(+m[1], +m[2], schooljaarVan)}-${p2(m[2])}-${p2(m[1])}`
  return ''
}

export function parseTijdCel(raw) {
  if (!raw) return ''
  if (typeof raw === 'number') {
    if (raw >= 1 && raw % 1 > 0) raw = raw % 1
    if (raw < 1) { const t = Math.round(raw * 1440); return `${p2(Math.floor(t / 60))}:${p2(t % 60)}` }
    return `${p2(Math.floor(raw))}:00`
  }
  if (raw instanceof Date) return `${p2(raw.getHours())}:${p2(raw.getMinutes())}`
  const s = String(raw).trim()
  let m = s.match(/^(\d{1,2})[:.](\d{2})/)
  if (m) return `${p2(parseInt(m[1]))}:${m[2]}`
  m = s.match(/^(\d{1,2})$/)
  if (m) return `${p2(parseInt(m[1]))}:00`
  return s
}

// "150 min", "3uur", "50" → minuten (getal zonder eenheid alleen als dat mag)
export function duurUitTekst(t, kaalGetal) {
  let m = String(t).match(/(\d+(?:[.,]\d+)?)\s*(?:min|minuten|m\b)/i)
  if (m) return Math.round(parseFloat(m[1].replace(',', '.')))
  m = String(t).match(/(\d+(?:[.,]\d+)?)\s*(?:uur|u\b|hr|h\b)/i)
  if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * 60)
  if (kaalGetal && (m = String(t).match(/^\s*(\d{2,3})\s*$/))) return +m[1]
  return 0
}

function regelsUitLijst(rows, schooljaarVan) {
  let kopRij = -1, kol = {}, best = 0
  rows.slice(0, 20).forEach((r, i) => {
    const m = detecteerKolommen(r.map(String))
    if (m.klas === undefined || m.vak === undefined) return
    const n = Object.keys(m).length
    if (n > best) { best = n; kopRij = i; kol = m }
  })
  if (kopRij < 0) return null
  const koppen = rows[kopRij].map(String)
  const data = rows.slice(kopRij + 1).filter(r => r.some(c => String(c).trim() !== ''))
  if (kol.datum === undefined) {
    for (let i = 0; i < koppen.length; i++) {
      if (Object.values(kol).includes(i)) continue
      const w = data.map(r => r[i]).filter(v => v !== '')
      if (w.length && w.filter(v => isGeldigeDatum(parseDatum(v, schooljaarVan))).length >= w.length * 0.6) { kol.datum = i; break }
    }
  }
  const cel = (r, veld) => (kol[veld] !== undefined ? r[kol[veld]] : '')
  const regels = []
  for (const row of data) {
    const klas = String(cel(row, 'klas') || '').trim()
    const vak = String(cel(row, 'vak') || '').trim()
    if (!klas || !vak) continue
    let datum = parseDatum(cel(row, 'datum'), schooljaarVan)
    if (!isGeldigeDatum(datum)) datum = parseDatum(cel(row, 'dag'), schooljaarVan)
    if (!isGeldigeDatum(datum)) datum = ''
    let start = '', eind = ''
    const bereik = parseTijdBereik(cel(row, 'start')) || parseTijdBereik(cel(row, 'eind'))
    if (bereik) { start = bereik.start; eind = bereik.eind } else { start = parseTijdCel(cel(row, 'start')); eind = parseTijdCel(cel(row, 'eind')) }
    if (!/^\d{2}:\d{2}$/.test(start)) start = ''
    if (!/^\d{2}:\d{2}$/.test(eind)) eind = ''
    const lu = parseInt(cel(row, 'lesuur'))
    if (!start && lu >= 1 && lu <= LESSEN.length) start = fmtMin(parseTijd(LESSEN[lu - 1].time.split('–')[0]))
    let dur = start && eind ? parseTijd(eind) - parseTijd(start) : 0
    if (!(dur > 0)) dur = duurUitTekst(String(cel(row, 'duur') || ''), true)
    const rawDatum = cel(row, 'datum') || cel(row, 'dag')
    regels.push({
      klas, vak, datum, dag: String(cel(row, 'dag') || ''), start, dur,
      jaarBekend: typeof rawDatum === 'number' || /\d{4}/.test(String(rawDatum)),
      lokaal: String(cel(row, 'lokaal') || '').trim(),
      onderwerp: kol.onderwerp !== undefined ? String(cel(row, 'onderwerp') || '').trim() : '',
    })
  }
  const namen = { klas: 'Klas', vak: 'Vak', datum: 'Datum', dag: 'Dag', start: 'Start', eind: 'Einde', duur: 'Duur', lesuur: 'Lesuur', lokaal: 'Lokaal', onderwerp: 'Onderwerp' }
  const herkend = Object.keys(namen).filter(v => kol[v] !== undefined).map(v => `${namen[v]} = “${koppen[kol[v]]}”`)
  return { regels, uitleg: `Herkend als lijst: ${herkend.join(' · ')}.`, zonderTijd: kol.start === undefined && kol.lesuur === undefined }
}

function regelsUitBlokschema(rows, schooljaarVan) {
  const isTijd = (v) => /^\s*\d{1,2}[.:]\d{2}\s*u?\s*$/i.test(String(v))
  const isDatumKop = (v) => {
    if (typeof v === 'number') return v > 20000 && v < 80000
    const t = String(v).toLowerCase()
    return /\d/.test(t) && (/(ma|di|wo|do|vr|za|zo)[a-z]*\.?\s+\d/.test(t) || MAANDEN.some(m => t.includes(m))) && isGeldigeDatum(parseDatum(v, schooljaarVan))
  }
  const isPauze = (v) => /^\s*p(auze)?\s*$/i.test(String(v))
  const regels = []
  const blokken = []
  let wachtOpKlassen = false
  rows.forEach((r, i) => {
    const datumCellen = r.map((v, j) => ({ v, j })).filter(x => x.v !== '' && isDatumKop(x.v))
    if (datumCellen.length) {
      blokken.push({ dagen: datumCellen.map(x => ({ col: x.j, datum: parseDatum(x.v, schooljaarVan), tekst: String(x.v) })), klasKol: {}, rijen: [] })
      wachtOpKlassen = true
      return
    }
    const blok = blokken[blokken.length - 1]
    if (!blok) return
    if (wachtOpKlassen) {
      const cellen = r.map((v, j) => ({ v: String(v).trim(), j })).filter(x => x.v)
      if (!cellen.length) return
      cellen.forEach(x => {
        const dag = [...blok.dagen].reverse().find(d => d.col <= x.j)
        if (dag) blok.klasKol[x.j] = { klas: x.v, dag }
      })
      wachtOpKlassen = false
      return
    }
    if (/^legenda/i.test(String(r.find(v => String(v).trim()) || '').trim())) { blokken.push({ dagen: [], klasKol: {}, rijen: [], stop: true }); return }
    if (blok.tijdKol === undefined) { const t = r.findIndex(isTijd); if (t >= 0) blok.tijdKol = t }
    const tj = blok.tijdKol !== undefined && isTijd(r[blok.tijdKol]) ? blok.tijdKol : -1
    if (tj >= 0) blok.rijen.push({ i, tijd: parseTijdCel(String(r[tj]).replace(/u/i, '').replace('.', ':')), tj, r })
    else if (blok.tijdKol !== undefined ? isPauze(r[blok.tijdKol]) : r.some(isPauze)) blok.rijen.push({ i, pauze: true })
    else if (r.some(v => String(v).trim()) && blok.rijen.length && !blok.rijen[blok.rijen.length - 1].pauze) {
      const vorige = blok.rijen[blok.rijen.length - 1]
      blok.rijen.push({ i, tijd: vorige.tijd, tj: -1, r, vervolg: true })
    }
  })
  blokken.filter(b => !b.stop).forEach(blok => {
    const tijden = blok.rijen
    let laatsteStd = 60
    tijden.forEach((rij, n) => {
      if (rij.pauze) return
      let std = rij.vervolg ? laatsteStd : 60
      const volgende = rij.vervolg ? null : tijden.slice(n + 1).find(x => !x.pauze && !x.vervolg)
      if (volgende) {
        const pauze = tijden.slice(n + 1, tijden.indexOf(volgende)).some(x => x.pauze)
        std = parseTijd(volgende.tijd) - parseTijd(rij.tijd) - (pauze ? 30 : 0)
        if (!(std >= 30)) std = 60
      }
      if (!rij.vervolg) laatsteStd = std
      rij.r.forEach((v, j) => {
        if (j === rij.tj || String(v).trim() === '') return
        const k = blok.klasKol[j]
        if (!k || !k.dag.datum) return
        const regelsCel = String(v).split(/\r?\n/).map(x => x.trim()).filter(Boolean)
        const celDuur = regelsCel.map(x => duurUitTekst(x, false)).find(Boolean) || 0
        const isOmschr = (x) => !isTijd(x) && !duurUitTekst(x, false) && normVak(x.replace(/\b(po|pta|sv|so)\b\.?|\*/gi, '')).length > 5
        let omschr = '', vorigeOmschr = false
        const vakRegels = []
        regelsCel.forEach(x => {
          if (isOmschr(x) || (vorigeOmschr && /^[a-z]/.test(x))) {
            omschr += (omschr && !/^[a-z]/.test(x) ? ' ' : '') + x; vorigeOmschr = true
          } else { vakRegels.push(x); vorigeOmschr = false }
        })
        if (!vakRegels.some(x => !isTijd(x) && !duurUitTekst(x, false)) && omschr) vakRegels.push(omschr)
        vakRegels.forEach(txt => {
          if (isTijd(txt)) return
          if (duurUitTekst(txt, false) && !txt.replace(/(\d+(?:[.,]\d+)?)\s*(min(uten)?\.?|uur|u)\b/gi, '').replace(/[^a-z]/gi, '')) return
          const eigenDuur = duurUitTekst(txt, false)
          const schoon = txt.replace(/(\d+(?:[.,]\d+)?)\s*(min(uten)?\.?|uur)\b/gi, '').trim()
          const extra = (schoon.match(/\b(po|pta|sv|mondeling|herkansing|so)\b/gi) || []).map(x => x.toUpperCase())
          const vak = schoon.replace(/\b(po|pta|sv|mondeling|herkansing|so)\b\.?|\*/gi, '').replace(/\s+/g, ' ').replace(/^[\s.,;:-]+|[\s.,;:-]+$/g, '').trim()
          if (!vak) return
          regels.push({
            klas: k.klas, vak, datum: k.dag.datum, dag: k.dag.tekst, jaarBekend: /\d{4}/.test(k.dag.tekst),
            start: rij.tijd, dur: eigenDuur || celDuur || std, lokaal: '',
            onderwerp: [...extra, txt === omschr ? '' : omschr].filter(Boolean).join(' · '),
          })
        })
      })
    })
  })
  if (!regels.length) return null
  const nDagen = new Set(regels.map(r => r.datum)).size, nKlassen = new Set(regels.map(r => r.klas)).size
  return { regels, uitleg: `Herkend als blokkenschema: ${nDagen} dag${nDagen === 1 ? '' : 'en'}, ${nKlassen} klassen.`, zonderTijd: false }
}

// Vakken van een leerling (platte lijst of per periode)
function vakkenVan(stu) {
  const v = stu.vakken_per_periode && Object.keys(stu.vakken_per_periode).length ? stu.vakken_per_periode : stu.vakken
  if (Array.isArray(v)) return v
  return Object.values(v ?? {}).flat()
}
// Toevoegingen achter een vak in het blokkenschema: "Fa sv.", "Na PO", "En lv"
const VAK_TOEVOEGING = /^(sv|so|po|pta|se|lv|kl|kluv|lb|mon|mondeling|schriftelijk|herk|herkansing|deel\d?|\d)\.?$/i
// Mogelijke vakafkortingen uit een cel: "Wi A / Wi B" → wia, wib; "Fa sv." → fasv, fa
export function vakDelen(excelVak) {
  const uit = []
  for (const deel of String(excelVak ?? '').split(/[/,&]|(?:\s+en\s+)/i).map(p => p.trim()).filter(Boolean)) {
    uit.push(normVak(deel))
    const woorden = deel.split(/\s+/)
    if (woorden.length > 1 && woorden.slice(1).every(w => VAK_TOEVOEGING.test(w))) uit.push(normVak(woorden[0]))
  }
  return [...new Set(uit.filter(Boolean))]
}
// "Wi A / Wi B" telt als WiA of WiB
export function volgtVak(stu, excelVak) {
  const delen = vakDelen(excelVak)
  const eigen = vakkenVan(stu).map(normVak)
  return delen.some(d => eigen.includes(d))
}
// Klassen vergelijken zonder de locatieletter J en de topsportletter X ervoor (JXH5 = XH5 = H5)
const klasSleutel = (k) => kopNorm(k).replace(/^j?x?(?=[a-z]+\d)/, '')

/**
 * Leest de rijen van het eerste werkblad en koppelt elke toets aan de
 * leerlingen uit die klas die het vak volgen.
 * → { toetsen: [{ student_id|null, student_naam, klas, vak, datum, tijdstip, duur_minuten, lokaal, onderwerp }], uitleg, meldingen }
 */
export function leesToetsrooster(rows, leerlingen, { schooljaarVan } = {}) {
  const res = regelsUitLijst(rows, schooljaarVan) || regelsUitBlokschema(rows, schooljaarVan)
  if (!res || !res.regels.length) return null
  const toetsen = []
  let zonderDatum = 0
  const appKlassen = new Set(leerlingen.map(s => klasSleutel(s.klass)).filter(Boolean))
  const andereKlassen = new Set()
  const wd = (ds) => (new Date(`${ds}T12:00:00`).getDay() + 6) % 7
  for (const rg of res.regels) {
    const klassen = rg.klas.split(/[,;/]|\s+en\s+/i).map(klasSleutel).filter(Boolean)
    if (!klassen.some(k => appKlassen.has(k))) { andereKlassen.add(rg.klas); continue }
    if (!rg.datum) zonderDatum++
    const dagTxt = kopNorm(String(rg.dag || '').split(/\s/)[0])
    const dagNr = WEEKDAGEN[dagTxt] ?? WEEKDAGEN[dagTxt.slice(0, 2)] ?? null
    if (rg.datum && dagNr !== null && !rg.jaarBekend && wd(rg.datum) !== dagNr) {
      const y = +rg.datum.slice(0, 4)
      const alt = [y - 1, y + 1].map(j => j + rg.datum.slice(4)).find(ds => wd(ds) === dagNr)
      if (alt) rg.datum = alt
    }
    const basis = {
      klas: rg.klas, vak: rg.vak, onderwerp: rg.onderwerp || '', datum: rg.datum || null,
      tijdstip: rg.start || null, duur_minuten: rg.start && rg.dur > 0 ? rg.dur : null, lokaal: rg.lokaal || null,
    }
    const matches = leerlingen.filter(s => klassen.includes(klasSleutel(s.klass)) && volgtVak(s, rg.vak))
    if (!matches.length) toetsen.push({ ...basis, student_id: null, student_naam: `(geen leerling in ${rg.klas})` })
    else matches.forEach(s => toetsen.push({ ...basis, student_id: s.id, student_naam: s.name }))
  }
  const meldingen = []
  if (andereKlassen.size) meldingen.push(`${andereKlassen.size} klas${andereKlassen.size === 1 ? '' : 'sen'} zonder leerlingen in de app overgeslagen.`)
  if (zonderDatum) meldingen.push(`${zonderDatum} toets${zonderDatum === 1 ? '' : 'en'} zonder herkenbare datum.`)
  if (res.zonderTijd) meldingen.push('Geen starttijd gevonden; de toetsen beslaan een heel lesuur.')
  return { toetsen, uitleg: res.uitleg, meldingen, overgeslagen: [...andereKlassen] }
}

// Het lesuur waarvan de begintijd het dichtst bij deze tijd ligt
export function lesuurBijTijd(tijd) {
  if (!tijd) return null
  const min = parseTijd(tijd)
  let best = null, bestDiff = Infinity
  for (const s of LESSEN) {
    const d = Math.abs(parseTijd(s.time.split('–')[0]) - min)
    if (d < bestDiff) { bestDiff = d; best = s }
  }
  return best
}
