// PTA-toetsen in de app (tabel pta_toetsen, gegenereerd uit de PTA-PDF's).
import { vakDelen } from './toetsimport'

// Leerjaar van een leerling zoals bij de PTA's: T3, T4, H4, H5, V4, V5, V6
export function leerjaarVan(s) {
  const soort = String(s?.onderwijssoort ?? '').toUpperCase()
  const letter = /HAVO/.test(soort) ? 'H' : /VWO|GYMNASIUM|ATHENEUM/.test(soort) ? 'V'
    : /MAVO|VMBO|GT|TL/.test(soort) ? 'T' : null
  if (letter && s?.year) return `${letter}${s.year}`
  // Anders uit de klasnaam: "H5", "5H2" of "V4a"
  const k = String(s?.klass ?? '').toUpperCase()
  const m = k.match(/^([THV])(\d)/) ?? k.match(/^(\d)([THV])/)
  if (!m) return null
  return /\d/.test(m[1]) ? `${m[2]}${m[1]}` : `${m[1]}${m[2]}`
}

const gelijk = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

// Vakken van een leerling: vast en per periode
export const vakkenVan = (s) => [...new Set([...(Array.isArray(s?.vakken) ? s.vakken : []), ...Object.values(s?.vakken_per_periode ?? {}).flat()])]

export const volgtVak = (s, vak) => vakkenVan(s).some(v => gelijk(v, vak))

// Onderwerp voor in de planner en de toetsenlijst: "SE04 Tedtalk"
export const ptaOnderwerp = (t) => [t.code, t.omschrijving].filter(Boolean).join(' ').slice(0, 120)

// Kort: "per 2 · 100 min · weging 25"
export function ptaDetails(t) {
  return [
    t.periode ? `periode ${t.periode}` : t.moment,
    t.duur_minuten ? `${t.duur_minuten} min` : t.duur_tekst,
    t.soort && !/^toets$/i.test(t.soort) ? t.soort : null,
    t.weging != null ? `weging ${t.weging}` : null,
  ].filter(Boolean).join(' · ')
}

// Map pta_toets_id → Set(student_id) van wie hem al gepland heeft
export function geplandPerPtaToets(toetsenImport) {
  const m = new Map()
  for (const r of toetsenImport ?? []) {
    if (!r.pta_toets_id || !r.student_id || r.status === 'verwijderd') continue
    if (!m.has(r.pta_toets_id)) m.set(r.pta_toets_id, new Set())
    m.get(r.pta_toets_id).add(r.student_id)
  }
  return m
}

// ── Toetsen uit het blokkenschema (of een andere import) aan het PTA koppelen ──

const norm = (v) => String(v ?? '').toLowerCase().replace(/[\s/\-.]/g, '')

// Periode van een datum: de hoeveelste toetsweek van het jaar (blokkenschema),
// anders de schoolperiode waarin de datum valt ("Periode 2" of de volgorde),
// anders de eerstvolgende toetsweek.
export function maakPeriodeVan(toetsweken = [], periodes = []) {
  const tw = [...toetsweken].filter(t => t.date_from).sort((a, b) => a.date_from.localeCompare(b.date_from))
  const pr = [...periodes].filter(p => p.date_from && p.date_to).sort((a, b) => a.date_from.localeCompare(b.date_from))
  const nummer = (naam, i) => Number(String(naam ?? '').match(/\d/)?.[0]) || i + 1
  return (datum) => {
    if (!datum) return null
    const w = tw.findIndex(t => datum >= t.date_from && datum <= (t.date_to ?? t.date_from))
    if (w >= 0) return nummer(tw[w].name, w)
    const p = pr.find(x => datum >= x.date_from && datum <= x.date_to)
    if (!p) {
      // Buiten een periode: de eerstvolgende toetsweek (die sluit de periode af), anders de laatste
      if (!tw.length) return null
      const volgende = tw.findIndex(t => datum <= (t.date_to ?? t.date_from))
      const i = volgende >= 0 ? volgende : tw.length - 1
      return nummer(tw[i].name, i)
    }
    const zelfdeSoort = pr.filter(x => (x.period_type_id ?? x.period_type) === (p.period_type_id ?? p.period_type))
    return nummer(p.name, zelfdeSoort.indexOf(p))
  }
}

/**
 * Zoekt de PTA-toets bij een geïmporteerde toets van één leerling.
 *   rij        { vak, onderwerp, datum, duur_minuten }
 *   ptaToetsen alle PTA-toetsen; al: Set van pta_toets_id's die deze leerling al heeft
 *   inhalen    Set "pta_toets_id|student_id" (uit vorig jaar, nog plannen)
 * → { id } bij één duidelijke toets, anders { id: null, kandidaten }
 */
export function zoekPtaToets(rij, leerling, ptaToetsen, { periodeVan, al = new Set(), inhalen = new Set() } = {}) {
  const lj = leerjaarVan(leerling)
  if (!lj) return { id: null, kandidaten: [] }
  const delen = vakDelen(rij.vak)
  let k = ptaToetsen.filter(t => t.leerjaar === lj
    && (delen.includes(norm(t.vak)) || delen.includes(norm(t.vak_naam)))
    && volgtVak(leerling, t.vak)
    && (t.dit_jaar || inhalen.has(`${t.id}|${leerling.id}`))
    && !al.has(t.id))
  const kandidaten = k
  const een = (lijst) => lijst.length === 1 ? { id: lijst[0].id, kandidaten } : null
  // 1. De code staat erbij: "SE03" of "PO SE11"
  const code = String(rij.onderwerp ?? '').match(/\b([A-Z]{1,4})\s?(\d{1,3})\b/i)
  if (code) {
    const c = `${code[1]}${code[2]}`.toUpperCase()
    const r = een(k.filter(t => t.code.toUpperCase() === c))
    if (r) return r
  }
  // 2. Dezelfde periode
  const p = periodeVan?.(rij.datum)
  if (p == null) return { id: null, kandidaten }
  k = k.filter(t => t.periode === p)
  let r = een(k)
  if (r) return r
  // Toevoeging bij het vak: "Fa sv." = schrijfvaardigheid, "En lv" = leesvaardigheid …
  const soorten = { sv: /schrijf/i, lv: /lees/i, kl: /kijk|luister/i, kluv: /kijk|luister/i, po: /praktisch|^po\b|\bpo\b/i, mon: /mondeling|spreek|gesprek/i }
  const extra = String(rij.vak ?? '').toLowerCase().match(/\b(sv|lv|kluv|kl|po|mon)\b/)
  if (extra) {
    r = een(k.filter(t => soorten[extra[1]].test(`${t.omschrijving ?? ''} ${t.soort ?? ''} ${t.wijze ?? ''}`)))
    if (r) return r
  }
  // 3. In een toetsweek: de schriftelijke toetsen
  const schriftelijk = k.filter(t => /schrift|toets/i.test(`${t.wijze ?? ''} ${t.soort ?? ''}`) && !/praktische|handelings|mondeling|presentatie/i.test(`${t.soort ?? ''} ${t.wijze ?? ''}`))
  r = een(schriftelijk)
  if (r) return r
  // 4. Dezelfde duur
  if (rij.duur_minuten) {
    r = een((schriftelijk.length ? schriftelijk : k).filter(t => t.duur_minuten === rij.duur_minuten))
    if (r) return r
  }
  return { id: null, kandidaten }
}
