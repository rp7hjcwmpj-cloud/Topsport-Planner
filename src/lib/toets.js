import { supabase } from './supabase'
import { MORNING_SLOTS, SCHOOL_SLOTS, EVENING_SLOTS } from './slots'

// Een toets staat in de planner als statuskleur "Toets" (yellow) in elk uur dat
// hij raakt, met een vaste opmerking: "Toets WiA – Hoofdstuk 3 (50 min)", of
// "(50 min, PTA)" bij een PTA-toets. De begintijd en de duur staan erbij in
// toets_begin en toets_minuten; onder_kleur is de status die het uur had vóór
// de toets. Zonder begintijd (oude toetsen, of herpland bij verlof) geldt het
// hele uur als toets.

// Lengtes als de school er (nog) geen heeft ingesteld bij Instellingen
export const STANDAARD_LENGTES = [
  { naam: '50 min toets', minuten: 50 },
  { naam: '100 min toets', minuten: 100 },
]

export function toetsNotitie({ vak, onderwerp, minuten, pta }) {
  const kern = `Toets ${vak.trim()}${onderwerp?.trim() ? ` – ${onderwerp.trim()}` : ''}`
  const staart = ` (${minuten} min${pta ? ', PTA' : ''})`
  return kern.slice(0, 200 - staart.length) + staart
}

// Leest vak, onderwerp en duur terug uit de opmerking (null als het geen
// toets-opmerking in dit formaat is).
export function leesToetsNotitie(note) {
  const m = /^Toets (.+?)(?: – (.*))? \((\d{1,3}) min(, PTA)?\)$/.exec(note ?? '')
  return m ? { vak: m[1], onderwerp: m[2] ?? '', minuten: Number(m[3]), pta: !!m[4] } : null
}

// ── Tijden ────────────────────────────────────────────────────────────────────

// '9:40' of '09:40:00' → minuten sinds middernacht
export const naarMinuten = (tijd) => {
  const [u, m] = String(tijd).split(':').map(Number)
  return u * 60 + (m || 0)
}
// 580 → '9:40'
export const naarTijd = (min) => `${Math.floor(min / 60) % 24}:${String(min % 60).padStart(2, '0')}`
// 580 → '09:40' (voor <input type="time"> en de database)
export const naarTijdVeld = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

// Begin en einde van een uur in minuten; '23:00–0:00' eindigt om 24:00
export function slotTijden(slot) {
  const [van, tot] = slot.time.split('–').map(naarMinuten)
  return { van, tot: tot <= van ? tot + 24 * 60 : tot }
}

// Alle uren op volgorde (zonder pauzes)
const UREN = [...MORNING_SLOTS, ...SCHOOL_SLOTS.filter(s => s.kind === 'lesson'), ...EVENING_SLOTS]

// De uren die een toets raakt, op volgorde
export function urenVoorToets(begin, minuten) {
  const van = naarMinuten(begin), tot = van + minuten
  return UREN.filter(s => { const t = slotTijden(s); return t.van < tot && t.tot > van })
}

// Welk deel van dit uur valt binnen de toets? { van, tot } als fractie van het
// uur (0 = begin, 1 = einde); null als het hele uur toets is.
export function toetsDeel(entry, slot) {
  if (entry?.color !== 'yellow' || !entry.toets_begin || !entry.toets_minuten) return null
  const t = slotTijden(slot)
  const begin = naarMinuten(entry.toets_begin), eind = begin + entry.toets_minuten
  const van = Math.max(0, (begin - t.van) / (t.tot - t.van))
  const tot = Math.min(1, (eind - t.van) / (t.tot - t.van))
  return van <= 0 && tot >= 1 ? null : { van, tot: Math.max(van, tot) }
}

// "9:20–10:10" voor een toets met begintijd; anders null
export function toetsTijdTekst(entry) {
  if (!entry?.toets_begin || !entry.toets_minuten) return null
  const begin = naarMinuten(entry.toets_begin)
  return `${naarTijd(begin)}–${naarTijd(begin + entry.toets_minuten)}`
}

// "Uur 3" voor lesuren, anders de tijd (ochtend en avond hebben geen nummer)
export const uurNaam = (slot) => slot.kind === 'lesson' ? slot.label : slot.time

// ── Opslaan ───────────────────────────────────────────────────────────────────

const KOLOMMEN = 'date, slot_id, color, note, toets_begin, toets_minuten, onder_kleur'
const kort = (tijd) => tijd ? String(tijd).slice(0, 5) : null

// De planning van één leerling op één dag, per uur
export async function laadDag(studentId, datum) {
  const { data, error } = await supabase.from('schedule_entries').select(KOLOMMEN)
    .eq('student_id', studentId).eq('date', datum)
  if (error) return null
  return Object.fromEntries(data.map(r => [r.slot_id, r]))
}

// De uren van dezelfde toets als het aangeklikte uur: zelfde opmerking en
// zelfde begintijd op die dag
export function urenVanToets(dag, slotId) {
  const e = dag[slotId]
  if (e?.color !== 'yellow') return []
  return Object.values(dag).filter(r => r.color === 'yellow' && r.note === e.note && kort(r.toets_begin) === kort(e.toets_begin))
}

// Begintijd ('HH:MM') van de toets op het aangeklikte uur: de opgeslagen
// begintijd, of bij een toets zonder begintijd het begin van zijn eerste uur
export function beginVanToets(dag, slotId) {
  const e = dag[slotId]
  if (e?.toets_begin) return kort(e.toets_begin)
  const eerste = UREN.find(u => urenVanToets(dag, slotId).some(r => r.slot_id === u.id))
  return eerste ? naarTijdVeld(slotTijden(eerste).van) : null
}

// Een uur dat geen toets meer is, krijgt de status van vóór de toets terug
async function zetTerug(studentId, datum, rijen, userId) {
  const terug = rijen.filter(r => r.onder_kleur), weg = rijen.filter(r => !r.onder_kleur)
  if (terug.length) {
    const { error } = await supabase.from('schedule_entries').upsert(terug.map(r => ({
      student_id: studentId, date: datum, slot_id: r.slot_id, color: r.onder_kleur, note: null,
      toets_begin: null, toets_minuten: null, onder_kleur: null,
      updated_by: userId, updated_at: new Date().toISOString(),
    })), { onConflict: 'student_id,date,slot_id' })
    if (error) return false
  }
  if (weg.length) {
    const { error } = await supabase.from('schedule_entries').delete()
      .eq('student_id', studentId).eq('date', datum).in('slot_id', weg.map(r => r.slot_id))
    if (error) return false
  }
  return true
}

/**
 * Toets inplannen of wijzigen. Geeft { slotId } van het eerste uur terug, of
 * { fout } met een melding (bijvoorbeeld: het toetslokaal is vol).
 * bestaandSlotId: het uur van de toets die wordt gewijzigd (anders null).
 */
export async function bewaarToets({ studentId, datum, bestaandSlotId, begin, minuten, note }) {
  const dag = await laadDag(studentId, datum)
  if (!dag) return { fout: 'De planning kon niet worden geladen. Probeer het opnieuw.' }
  const oud = bestaandSlotId ? urenVanToets(dag, bestaandSlotId) : []
  const uren = urenVoorToets(begin, minuten)
  if (uren.length === 0) return { fout: 'Op dit tijdstip is er geen uur in de planner.' }
  const bezet = uren.find(u => dag[u.id]?.color === 'yellow' && !oud.some(o => o.slot_id === u.id))
  if (bezet) return { fout: `Op ${uurNaam(bezet).toLowerCase()} staat al een andere toets.` }

  const { data: { user } } = await supabase.auth.getUser()
  const rijen = uren.map(u => {
    const was = dag[u.id]
    return {
      student_id: studentId, date: datum, slot_id: u.id, color: 'yellow', note,
      toets_begin: naarTijdVeld(naarMinuten(begin)), toets_minuten: minuten,
      // Was dit uur al deel van deze toets, dan blijft de status eronder zoals hij was
      onder_kleur: was?.color === 'yellow' ? was.onder_kleur ?? null : was?.color ?? null,
      updated_by: user?.id, updated_at: new Date().toISOString(),
    }
  })
  const { error } = await supabase.from('schedule_entries').upsert(rijen, { onConflict: 'student_id,date,slot_id' })
  // Is het toetslokaal vol, dan geeft de database een duidelijke melding terug
  if (error) return { fout: /toetslokaal/i.test(error.message ?? '') ? error.message : 'Opslaan is niet gelukt. Probeer het opnieuw.' }

  // Uren van de oude toets die er nu buiten vallen
  const vervallen = oud.filter(o => !uren.some(u => u.id === o.slot_id))
  if (!await zetTerug(studentId, datum, vervallen, user?.id)) {
    return { fout: 'De toets is opgeslagen, maar de oude uren konden niet worden vrijgemaakt.' }
  }
  return { slotId: uren[0].id }
}

// Toetsenlijst (toetsen_import) gelijk houden met de planner: een geplande toets
// waarvan op die dag geen toets (van dat vak) meer in de planner staat, is
// verwijderd. Geeft de ids terug die niet meer gepland zijn (ook als de
// gebruiker de lijst niet mag aanpassen, zodat het scherm toch klopt).
export async function ruimToetsenlijstOp(studentId, datums) {
  const dagen = [...new Set((datums ?? []).filter(Boolean))]
  if (!studentId || !dagen.length) return []
  const [{ data: rijen }, { data: uren }] = await Promise.all([
    supabase.from('toetsen_import').select('id, vak, gepland_datum').eq('student_id', studentId).eq('status', 'gepland').in('gepland_datum', dagen),
    supabase.from('schedule_entries').select('date, note').eq('student_id', studentId).eq('color', 'yellow').in('date', dagen),
  ])
  if (!rijen?.length) return []
  const gelijk = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
  const weg = rijen.filter(r => !(uren ?? []).some(u => u.date === r.gepland_datum
    && (() => { const n = leesToetsNotitie(u.note); return !n || gelijk(n.vak, r.vak) })())).map(r => r.id)
  if (weg.length) await supabase.from('toetsen_import').update({ status: 'verwijderd' }).in('id', weg)
  return weg
}

// Toets verwijderen: elk uur krijgt de status van vóór de toets terug
export async function verwijderToets({ studentId, datum, slotId }) {
  const dag = await laadDag(studentId, datum)
  if (!dag) return false
  const { data: { user } } = await supabase.auth.getUser()
  return zetTerug(studentId, datum, urenVanToets(dag, slotId), user?.id)
}
