// Rechten per functie (Instellingen → Rollen). De database kent dezelfde
// lijst (zie de migratie functies_en_rechten); wat uit staat, is ook in de
// database dicht.
export const RECHTEN = [
  { groep: 'Planners',   key: 'planner_bekijken',   label: 'Weekplanner van leerlingen bekijken' },
  { groep: 'Planners',   key: 'planner_bewerken',   label: 'Planner bewerken (status, toetsen, standaardrooster)' },
  { groep: 'Planners',   key: 'huiswerk_bekijken',  label: 'Huiswerkplanner bekijken' },
  { groep: 'Planners',   key: 'beschikbaarheid',    label: 'Eigen lesrooster en beschikbaarheid invullen' },
  { groep: 'Begeleiding', key: 'coachgesprek',      label: 'Coachgesprekken' },
  { groep: 'Begeleiding', key: 'vergadering',       label: 'Vergaderingen' },
  { groep: 'Begeleiding', key: 'verlof_beoordelen', label: 'Verlof beoordelen en toetsen herplannen' },
  { groep: 'Begeleiding', key: 'aanwezigheid',      label: 'Aanwezigheid doorgeven' },
  { groep: 'Begeleiding', key: 'toetslokaal',       label: 'Toetslokaal bekijken en surveilleren' },
  { groep: 'Begeleiding', key: 'ziek_melden',       label: 'Leerlingen ziek en beter melden' },
  { groep: 'Begeleiding', key: 'cijfers',           label: 'Cijfers invoeren en bekijken' },
  { groep: 'Beheer',     key: 'leerlingen_beheren', label: 'Leerlingen beheren, accounts koppelen en ouder-codes maken' },
  { groep: 'Beheer',     key: 'instellingen',       label: 'Schoolinstellingen (periodes, vakken, PTA’s, toetslokaal)' },
  { groep: 'Beheer',     key: 'alle_leerlingen',    label: 'Alle leerlingen zien (anders alleen de gekoppelde klassen)' },
]

// Een ouder ziet alleen het eigen kind; alleen deze rechten zijn voor ouders zinvol
export const OUDER_RECHTEN = ['planner_bekijken', 'huiswerk_bekijken']
