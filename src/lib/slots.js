// ── Slot definities (uit Planner 2.0) ─────────────────────────────────────────

// Ochtend: hele uren van 0:00 tot 8:00, daarna 8:00–8:25 tot het eerste lesuur.
export const MORNING_SLOTS = [
  { id: 'mr1', label: 'Vroeg 1', time: '0:00–1:00',  kind: 'extra' },
  { id: 'mr2', label: 'Vroeg 2', time: '1:00–2:00',  kind: 'extra' },
  { id: 'mr3', label: 'Vroeg 3', time: '2:00–3:00',  kind: 'extra' },
  { id: 'mr4', label: 'Vroeg 4', time: '3:00–4:00',  kind: 'extra' },
  { id: 'mr5', label: 'Vroeg 5', time: '4:00–5:00',  kind: 'extra' },
  { id: 'mr6', label: 'Vroeg 6', time: '5:00–6:00',  kind: 'extra' },
  { id: 'mr7', label: 'Vroeg 7', time: '6:00–7:00',  kind: 'extra' },
  { id: 'mr8', label: 'Vroeg 8', time: '7:00–8:00',  kind: 'extra' },
  { id: 'mr9', label: 'Vroeg 9', time: '8:00–8:25',  kind: 'extra' },
]

export const SCHOOL_SLOTS = [
  { id: 'u1',  label: 'Uur 1',  time: '8:25–8:55',   kind: 'lesson' },
  { id: 'u2',  label: 'Uur 2',  time: '8:55–9:40',   kind: 'lesson' },
  { id: 'u3',  label: 'Uur 3',  time: '9:40–10:25',  kind: 'lesson' },
  { id: 'u4',  label: 'Uur 4',  time: '10:25–11:10', kind: 'lesson' },
  { id: 'p1',  label: 'Pauze',  time: '11:10–11:30', kind: 'pause'  },
  { id: 'u5',  label: 'Uur 5',  time: '11:30–12:15', kind: 'lesson' },
  { id: 'u6',  label: 'Uur 6',  time: '12:15–13:00', kind: 'lesson' },
  { id: 'p2',  label: 'Pauze',  time: '13:00–13:30', kind: 'pause'  },
  { id: 'u7',  label: 'Uur 7',  time: '13:30–14:15', kind: 'lesson' },
  { id: 'u8',  label: 'Uur 8',  time: '14:15–15:00', kind: 'lesson' },
  { id: 'u9',  label: 'Uur 9',  time: '15:00–15:45', kind: 'lesson' },
  { id: 'u10', label: 'Uur 10', time: '15:45–16:30', kind: 'lesson' },
]

// Avond: 16:30–17:00 (aansluitend op uur 10), daarna hele uren tot 0:00.
export const EVENING_SLOTS = [
  { id: 'ev1', label: 'Avond 1', time: '16:30–17:00', kind: 'extra' },
  { id: 'ev2', label: 'Avond 2', time: '17:00–18:00', kind: 'extra' },
  { id: 'ev3', label: 'Avond 3', time: '18:00–19:00', kind: 'extra' },
  { id: 'ev4', label: 'Avond 4', time: '19:00–20:00', kind: 'extra' },
  { id: 'ev5', label: 'Avond 5', time: '20:00–21:00', kind: 'extra' },
  { id: 'ev6', label: 'Avond 6', time: '21:00–22:00', kind: 'extra' },
  { id: 'ev7', label: 'Avond 7', time: '22:00–23:00', kind: 'extra' },
  { id: 'ev8', label: 'Avond 8', time: '23:00–0:00',  kind: 'extra' },
]

export const DAYS = [
  { key: 'ma', label: 'Ma', fullLabel: 'Maandag'   },
  { key: 'di', label: 'Di', fullLabel: 'Dinsdag'   },
  { key: 'wo', label: 'Wo', fullLabel: 'Woensdag'  },
  { key: 'do', label: 'Do', fullLabel: 'Donderdag' },
  { key: 'vr', label: 'Vr', fullLabel: 'Vrijdag'   },
]

export const COLORS = {
  green:  { label: 'Aanwezig',  bg: '#D4EDDA', text: '#155724', border: '#28A745' },
  red:    { label: 'Training',  bg: '#F8D7DA', text: '#721C24', border: '#DC3545' },
  rose:   { label: 'Overig',    bg: '#FDEEF4', text: '#7D1D46', border: '#C2557A' },
  blue:   { label: 'Rust',      bg: '#D1ECF1', text: '#0C5460', border: '#17A2B8' },
  purple: { label: 'Wedstrijd', bg: '#E2D9F3', text: '#3D1A78', border: '#6F42C1' },
  yellow: { label: 'Toets',     bg: '#FFF3CD', text: '#856404', border: '#FFC107' },
  orange: { label: 'Toernooi', bg: '#FFE5D0', text: '#7D3A00', border: '#FD7E14' },
}

export const COLOR_ORDER = ['green', 'red', 'blue', 'purple', 'yellow', 'orange', 'rose']

// ── Datum helpers ──────────────────────────────────────────────────────────────

export function getMonday(date) {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  d.setHours(0, 0, 0, 0)
  return d
}

export function addDays(date, days) {
  const d = new Date(date)
  d.setDate(d.getDate() + days)
  return d
}

// Kalenderdatum in de eigen tijdzone als 'YYYY-MM-DD'. Niet via toISOString():
// die rekent in UTC, waardoor lokale middernacht in Nederland op de vorige dag
// uitkwam (vrijdag werd donderdag).
export function formatDate(date) {
  const j = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${j}-${m}-${d}`
}

export function getWeekDates(monday) {
  return DAYS.map((_, i) => addDays(monday, i))
}

export function getWeekNumber(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7)
}
