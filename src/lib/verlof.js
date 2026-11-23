import { SCHOOL_SLOTS } from './slots'

// Redenen voor verlof, met de statuskleur die de planner erbij krijgt
// (zelfde koppeling als de databasefunctie verlof_kleur).
export const VERLOF_REDENEN = [
  { key: 'wedstrijd', label: 'Wedstrijd', kleur: 'purple' },
  { key: 'toernooi',  label: 'Toernooi',  kleur: 'orange' },
  { key: 'training',  label: 'Extra training', kleur: 'red' },
  { key: 'overig',    label: 'Overig',    kleur: 'rose' },
]
export const redenLabel = (key) => VERLOF_REDENEN.find(r => r.key === key)?.label ?? key

export const VERLOF_STATUS = {
  aangevraagd: { label: 'In afwachting', bg: '#FEF3C7', fg: '#92400E' },
  goedgekeurd: { label: 'Goedgekeurd',   bg: '#D1FAE5', fg: '#065F46' },
  afgewezen:   { label: 'Afgewezen',     bg: '#FEE2E2', fg: '#991B1B' },
  ingetrokken: { label: 'Ingetrokken',   bg: '#F3F4F6', fg: '#6B7280' },
}

export const LESUREN = SCHOOL_SLOTS.filter(s => s.kind === 'lesson')

// 'YYYY-MM-DD' → "ma 12 okt" (zonder tijdzone-verschuiving)
export function datumKort(iso) {
  const [j, m, d] = iso.split('-').map(Number)
  return new Date(j, m - 1, d).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
}

// Een aanvraag loopt van datum_van t/m datum_tot. Op de eerste dag eventueel
// pas vanaf een lesuur (vanaf_uur), op de laatste dag eventueel tot en met een
// lesuur (tot_uur); leeg betekent de hele dag. Dagen ertussen zijn hele dagen.
// Oude aanvragen kunnen nog losse uren hebben (hele_dag = false, slot_ids).
const losseUren = (a) => a.hele_dag === false && Array.isArray(a.slot_ids)

// Valt dit lesuur (bv. 'u3') op deze dag ('YYYY-MM-DD') binnen de aanvraag?
export function valtInVerlof(a, datum, slotId) {
  if (datum < a.datum_van || datum > a.datum_tot || !/^u\d+$/.test(slotId)) return false
  if (losseUren(a)) return a.slot_ids.includes(slotId)
  const uur = Number(slotId.slice(1))
  if (datum === a.datum_van && uur < (a.vanaf_uur ?? 1)) return false
  if (datum === a.datum_tot && uur > (a.tot_uur ?? 10)) return false
  return true
}

// "ma 12 okt, hele dag" · "ma 12 okt, uur 3 t/m 5" ·
// "ma 12 okt vanaf uur 3 t/m wo 14 okt t/m uur 8"
export function periodeTekst(a) {
  if (losseUren(a)) {
    const nrs = a.slot_ids.map(id => id.replace('u', '')).sort((x, y) => x - y).join(', ')
    const dagen = a.datum_van === a.datum_tot ? datumKort(a.datum_van) : `${datumKort(a.datum_van)} t/m ${datumKort(a.datum_tot)}`
    return `${dagen}, uur ${nrs}`
  }
  if (a.datum_van === a.datum_tot) {
    if (!a.vanaf_uur && !a.tot_uur) return `${datumKort(a.datum_van)}, hele dag`
    const van = a.vanaf_uur ?? 1, tot = a.tot_uur ?? 10
    return `${datumKort(a.datum_van)}, ${van === tot ? `uur ${van}` : `uur ${van} t/m ${tot}`}`
  }
  const begin = `${datumKort(a.datum_van)}${a.vanaf_uur ? ` vanaf uur ${a.vanaf_uur}` : ''}`
  const eind  = `${datumKort(a.datum_tot)}${a.tot_uur ? ` t/m uur ${a.tot_uur}` : ''}`
  return `${begin} t/m ${eind}`
}

// Toetsen (statuskleur "Toets") die binnen een aanvraag vallen.
// regels: rijen uit schedule_entries met { student_id?, date, slot_id }
export function toetsenInVerlof(a, regels) {
  return regels
    .filter(r => (r.student_id === undefined || r.student_id === a.student_id) && valtInVerlof(a, r.date, r.slot_id))
    .sort((x, y) => x.date.localeCompare(y.date) || Number(x.slot_id.slice(1)) - Number(y.slot_id.slice(1)))
}
export const toetsTekst = (t) => `${datumKort(t.date)} uur ${t.slot_id.replace('u', '')}`

// De app laat andere onderdelen weten dat de planning door verlof is gewijzigd.
export const VERLOF_GEWIJZIGD = 'verlof-gewijzigd'
export const meldVerlofGewijzigd = () => window.dispatchEvent(new Event(VERLOF_GEWIJZIGD))

// De verlofteller deelt zijn lijst met open aanvragen (bv. met het dashboard)
// en opent zijn venster als een ander onderdeel daarom vraagt.
export const VERLOF_OPEN_LIJST = 'verlof-open-lijst'
export const VERLOF_TOON = 'verlof-toon'
export const toonVerlofVenster = () => window.dispatchEvent(new Event(VERLOF_TOON))
