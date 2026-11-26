// PTA-toetsen in de app (tabel pta_toetsen, gegenereerd uit de PTA-PDF's).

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
