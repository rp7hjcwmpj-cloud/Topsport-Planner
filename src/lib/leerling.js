// Onderwijssoorten waaruit je bij een leerling kiest (Leerlingen).
export const ONDERWIJSSOORTEN = [
  'VMBO-B', 'VMBO-K', 'VMBO-GT', 'MAVO', 'HAVO', 'VWO', 'Gymnasium',
]

// Onderwijssoort en klas als losse labels; alleen wat is ingevuld.
// Bijvoorbeeld ['HAVO', '4H2'] of alleen ['4H2'].
export function klasLabels(leerling) {
  return [leerling?.onderwijssoort, leerling?.klass].filter(Boolean)
}

// Als één tekst, bijvoorbeeld "HAVO · 4H2".
export function klasTekst(leerling) {
  return klasLabels(leerling).join(' · ')
}

// Klas, onderwijssoort en leerjaar in één tekst voor het balkje in de planner,
// bijvoorbeeld "4H2 · HAVO · leerjaar 4"; alleen wat is ingevuld.
export function klasBalk(leerling) {
  return [leerling?.klass, leerling?.onderwijssoort, leerling?.year ? `leerjaar ${leerling.year}` : null]
    .filter(Boolean).join(' · ')
}
