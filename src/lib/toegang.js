import { supabase } from './supabase'

// Toegang per klas of leerling (Instellingen → Rollen).
//
// Een medewerker zonder het recht "Alle leerlingen" ziet in het dashboard, de
// planners, Coachgesprek en verlof alleen de gekoppelde klassen en leerlingen.
// De database dwingt dat ook af, behalve voor wie leerlingen beheert (die
// beheert de hele school in Leerlingen). Beheerder en superadmin zien alles.

// Geeft een functie die zegt of deze gebruiker een leerling mag zien.
// leerling: { id, klass }
export async function leerlingFilter({ role, userId, schoolId }) {
  if (!['coordinator', 'coach', 'docent'].includes(role) || !userId || !schoolId) return () => true
  const [{ data: rechten }, { data }] = await Promise.all([
    supabase.rpc('rechten_van', { p_user: userId, p_school: schoolId }),
    supabase.from('begeleider_toegang').select('klass, student_id').eq('school_id', schoolId).eq('user_id', userId),
  ])
  if (Array.isArray(rechten) && rechten.includes('alle_leerlingen')) return () => true
  const klassen = new Set((data ?? []).map(r => r.klass).filter(Boolean))
  const ids = new Set((data ?? []).map(r => r.student_id).filter(Boolean))
  return (s) => !!s && (ids.has(s.id) || (!!s.klass && klassen.has(s.klass)))
}

// "2 klassen · 1 leerling" of null als er niets gekoppeld is
export function toegangTekst(rijen) {
  const k = rijen.filter(r => r.klass).length
  const l = rijen.filter(r => r.student_id).length
  if (k + l === 0) return null
  return [k ? `${k} klas${k === 1 ? '' : 'sen'}` : null, l ? `${l} leerling${l === 1 ? '' : 'en'}` : null].filter(Boolean).join(' · ')
}
