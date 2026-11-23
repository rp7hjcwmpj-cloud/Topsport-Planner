// Vaste pastelkleur per vak: hetzelfde vak heeft overal dezelfde kleur
// (huiswerkbalk, kaartjes en de HW-labels in de planner).
const KLEUREN = [
  { bg: '#FDF1DA', rand: '#F4D79A', tekst: '#8A5605', vol: '#F0A00A' },   // oranje
  { bg: '#E5EFF6', rand: '#B9D5E8', tekst: '#1F5F86', vol: '#2D82B5' },   // blauw
  { bg: '#E6F4EA', rand: '#B7DEC2', tekst: '#1E6B3A', vol: '#34A35A' },   // groen
  { bg: '#F1E9FA', rand: '#D5C2EE', tekst: '#5B3592', vol: '#8A5CC9' },   // paars
  { bg: '#FDE8EC', rand: '#F4BCC7', tekst: '#9A2B44', vol: '#D9546F' },   // roze
  { bg: '#E3F5F4', rand: '#AEDFDB', tekst: '#1D6863', vol: '#2BA39A' },   // turquoise
  { bg: '#FBEDE3', rand: '#F0CDB4', tekst: '#8C4521', vol: '#D9783F' },   // perzik
  { bg: '#EEF2DF', rand: '#D2DDA9', tekst: '#56631B', vol: '#8A9B2E' },   // olijf
  { bg: '#E9EBFA', rand: '#C3C8F0', tekst: '#33408F', vol: '#5866CF' },   // indigo
  { bg: '#FAF3D6', rand: '#EBDB97', tekst: '#76600E', vol: '#C9A417' },   // geel
  { bg: '#F7E6F3', rand: '#E6BEDD', tekst: '#843069', vol: '#B9529C' },   // magenta
  { bg: '#ECEAE6', rand: '#D6D2CA', tekst: '#4F4B44', vol: '#86817A' },   // steen
  { bg: '#E0F1FB', rand: '#A9D6F0', tekst: '#17607F', vol: '#2A9BD0' },   // hemelsblauw
  { bg: '#FCE9DF', rand: '#F3C2A9', tekst: '#8F3B1C', vol: '#E06A3A' },   // koraal
  { bg: '#EAF5E0', rand: '#C3E2A6', tekst: '#3F6A1A', vol: '#6BAE34' },   // lichtgroen
  { bg: '#F3E8E0', rand: '#DCC4B1', tekst: '#6B4429', vol: '#A06B45' },   // bruin
]

// Bekende vakken krijgen elk een eigen kleur (index in KLEUREN), zodat vakken
// die een leerling samen heeft nooit dezelfde kleur hebben.
const VAST = {
  NE: 0, EN: 1, DU: 2, FA: 3, BI: 4, WA: 5, WB: 8, WC: 13, WD: 9, NA: 6, SK: 7,
  EC: 10, 'M&O': 11, BE: 14, AK: 15, GS: 12, LO: 13, CKV: 9, KUA: 3, MU: 11, IN: 14,
  NLT: 15, MA: 12, FI: 15, LA: 10, GR: 7, BV: 4, TE: 6, DR: 1, ANW: 5, MEN: 8, PWS: 0,
}

const gekozen = new Map()

export function vakKleur(vak) {
  const v = String(vak || '').trim().toUpperCase()
  if (gekozen.has(v)) return gekozen.get(v)
  let k = KLEUREN[VAST[v]]
  if (!k) {
    let h = 0
    for (const t of v) h = (h * 31 + t.charCodeAt(0)) >>> 0
    k = KLEUREN[h % KLEUREN.length]
  }
  gekozen.set(v, k)
  return k
}
