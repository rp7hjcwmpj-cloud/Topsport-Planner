// Toegangsregels per tabel — de vertaling van de RLS-policies uit Plan-it.
//
// Per tabel:
//   readWhere(ctx, P)        SQL-voorwaarde voor lezen (null = niets zichtbaar)
//   canRead(ctx)             mag deze gebruiker de tabel überhaupt lezen
//   canWrite(ctx, op, row)   insert | update | delete; row = nieuwe waarden (insert/update)
//   writeWhere(ctx, P)       voorwaarde op bestaande rijen bij update/delete (standaard readWhere)
//   force(ctx, op)           waarden die de server altijd zelf zet
//   student                  kolom met de leerling: elke geschreven rij moet een
//                            leerling zijn die de gebruiker mag zien
//   readOnly                 nooit via de generieke API schrijven
//
// Kolommen met hidden: true in schema.js komen nooit naar buiten en kunnen
// niet via de generieke API worden geschreven.
import { zichtbareLeerlingenSql } from './auth.js'
import { forbidden, nowIso } from './db.js'

const BEWERK_ROL = ['admin', 'coordinator', 'coach']

// ── Bouwstenen ────────────────────────────────────────────────────────────

const q = (ctx, id) => ctx.db.q(id)

// Tabel met een kolom student_id
function leerlingTabel({ lees, schrijf, col = 'student_id', ...rest }) {
  return {
    student: col,
    canRead: lees,
    readWhere(ctx, P) {
      const sub = zichtbareLeerlingenSql(ctx, P)
      return sub ? `${q(ctx, col)} IN (${sub})` : null
    },
    canWrite: (ctx, op, row) => schrijf(ctx, op, row),
    ...rest,
  }
}

// Tabel met een kolom school_id
function schoolTabel({ lees, schrijf, extraWhere, ...rest }) {
  return {
    canRead: lees,
    readWhere(ctx, P) {
      if (!ctx.school) return null
      const w = `${q(ctx, 'school_id')} = ${P.add(ctx.school)}`
      const extra = extraWhere?.(ctx, P)
      return extra ? `${w} AND (${extra})` : w
    },
    canWrite: (ctx, op, row) => schrijf(ctx, op, row),
    force: (ctx, op) => (op === 'insert' ? { school_id: ctx.school } : {}),
    ...rest,
  }
}

const lid = (ctx) => !!ctx.school                              // iedereen van de school (ook leerling, ouder, klasscherm)
const medewerker = (ctx) => ctx.isMedewerker
const recht = (r) => (ctx) => ctx.heeftRecht(r)
const instellingen = recht('instellingen')
const plannerLezen = (ctx) => ctx.isMedewerker ? ctx.heeftRecht('planner_bekijken') || ctx.isAdmin
  : ['leerling', 'ouder', 'display'].includes(ctx.role) && ctx.mag('planner_bekijken')

// Schrijvers van de planning: beheerder, of een medewerker met het recht planner_bewerken
const plannerSchrijven = (ctx) => ctx.isAdmin || (ctx.isStaf && ctx.heeftRecht('planner_bewerken'))

const metDoor = (kolom) => (ctx, op) => (op === 'insert' ? { [kolom]: ctx.user?.id ?? null } : {})
const metUpdated = (doorKolom) => (ctx, op) => ({
  updated_at: nowIso(),
  ...(doorKolom ? { [doorKolom]: ctx.user?.id ?? null } : {}),
})

// ── Regels ────────────────────────────────────────────────────────────────

export const POLICIES = {
  organizations: {
    canRead: lid,
    readWhere: (ctx, P) => (ctx.school ? `${q(ctx, 'id')} = ${P.add(ctx.school)}` : null),
    canWrite: (ctx, op) => op === 'update' && instellingen(ctx),
    writable: ['name', 'logo_url', 'school_year', 'year_from', 'year_to', 'custom_period_label', 'email_domain'],
  },

  users: {
    canRead: (ctx) => !!ctx.user,
    readWhere(ctx, P) {
      if (ctx.isMedewerker) {
        return `${q(ctx, 'id')} = ${P.add(ctx.user.id)} OR ${q(ctx, 'id')} IN (SELECT ${q(ctx, 'user_id')} FROM ${q(ctx, 'user_roles')} WHERE ${q(ctx, 'school_id')} = ${P.add(ctx.school)})`
      }
      return `${q(ctx, 'id')} = ${P.add(ctx.user.id)}`
    },
    readOnly: true,
  },

  functies: schoolTabel({ lees: lid, schrijf: (ctx) => ctx.isAdmin }),

  user_roles: {
    canRead: (ctx) => !!ctx.user,
    readWhere(ctx, P) {
      const eigen = `${q(ctx, 'user_id')} = ${P.add(ctx.user.id)}`
      return ctx.isMedewerker ? `${eigen} OR ${q(ctx, 'school_id')} = ${P.add(ctx.school)}` : eigen
    },
    readOnly: true,     // rollen gaan via /api/beheer
  },

  students: {
    canRead: (ctx) => !!ctx.school,
    readWhere(ctx, P) {
      const sub = zichtbareLeerlingenSql(ctx, P)
      return sub ? `${q(ctx, 'id')} IN (${sub})` : null
    },
    canWrite: (ctx, op) => (op === 'delete' ? ctx.isAdmin : ctx.heeftRecht('leerlingen_beheren')),
    force: (ctx, op) => (op === 'insert' ? { school_id: ctx.school } : {}),
    protect: ['user_id'],
  },

  begeleider_toegang: schoolTabel({
    lees: (ctx) => !!ctx.user,
    extraWhere: (ctx, P) => (ctx.isAdmin || ctx.role === 'coordinator') ? null : `${q(ctx, 'user_id')} = ${P.add(ctx.user.id)}`,
    schrijf: (ctx) => ctx.isAdmin,
  }),

  classes: schoolTabel({ lees: medewerker, schrijf: (ctx) => ctx.isAdmin || ctx.role === 'coordinator' }),

  class_members: {
    canRead: medewerker,
    readWhere: (ctx, P) => `${q(ctx, 'class_id')} IN (SELECT ${q(ctx, 'id')} FROM ${q(ctx, 'classes')} WHERE ${q(ctx, 'school_id')} = ${P.add(ctx.school)})`,
    canWrite: (ctx) => ctx.isAdmin || ctx.role === 'coordinator',
    checkInsert: 'class_id',
  },

  schedule_entries: leerlingTabel({
    lees: plannerLezen,
    schrijf: plannerSchrijven,
    force: metUpdated('updated_by'),
    hooks: 'planning',
  }),

  default_schedules: leerlingTabel({
    lees: plannerLezen,
    schrijf: plannerSchrijven,
    force: metUpdated('updated_by'),
  }),

  student_rooster: leerlingTabel({
    lees: plannerLezen,
    schrijf: (ctx) => ctx.heeftRecht('leerlingen_beheren'),
  }),

  huiswerk_cards: leerlingTabel({
    lees: (ctx) => ctx.isMedewerker ? ctx.heeftRecht('huiswerk_bekijken') || ctx.heeftRecht('planner_bekijken')
      : ['leerling', 'ouder'].includes(ctx.role) && (ctx.mag('huiswerk_bekijken') || ctx.mag('planner_bekijken')),
    // Huiswerk plant de leerling zelf
    schrijf: (ctx) => ctx.role === 'leerling',
    force: metDoor('created_by'),
  }),

  aanwezigheid: leerlingTabel({
    lees: (ctx) => ctx.isMedewerker ? ctx.heeftRecht('aanwezigheid') || ctx.heeftRecht('planner_bekijken')
      : ['leerling', 'ouder'].includes(ctx.role),
    schrijf: (ctx) => ctx.heeftRecht('aanwezigheid'),
    force: (ctx) => ({ door: ctx.user?.id ?? null, updated_at: nowIso() }),
  }),

  coach_talks: leerlingTabel({
    lees: recht('coachgesprek'),
    schrijf: recht('coachgesprek'),
    force: (ctx, op) => ({
      updated_at: nowIso(),
      ...(op === 'insert' ? { school_id: ctx.school, coach_id: ctx.user?.id ?? null } : {}),
    }),
  }),

  verlof_aanvragen: leerlingTabel({
    lees: (ctx) => ctx.isMedewerker ? ctx.heeftRecht('verlof_beoordelen') : ctx.role === 'leerling',
    // Een aanvraag doet de leerling (of een begeleider namens de leerling);
    // beoordelen, intrekken en toetsen verplaatsen gaan via /api/rpc.
    schrijf: (ctx, op, row) => op === 'insert'
      && (ctx.role === 'leerling' || ctx.heeftRecht('verlof_beoordelen'))
      && (row.status ?? 'aangevraagd') === 'aangevraagd' && !row.toets_herplannen
      && !row.beoordeeld_door && !row.beoordeeld_op,
    force: (ctx, op) => (op === 'insert' ? { school_id: ctx.school, aangevraagd_door: ctx.user?.id ?? null, status: 'aangevraagd' } : {}),
  }),

  ziekmeldingen: leerlingTabel({
    lees: (ctx) => ctx.isMedewerker ? ctx.heeftRecht('planner_bekijken') || ctx.heeftRecht('ziek_melden')
      : ['leerling', 'ouder'].includes(ctx.role),
    schrijf: recht('ziek_melden'),
    force: (ctx, op) => (op === 'insert'
      ? { school_id: ctx.school, gemeld_door: ctx.user?.id ?? null, gemeld_door_naam: ctx.naam, gemeld_op: nowIso() }
      : {}),
  }),

  cijfers: leerlingTabel({
    lees: (ctx) => ctx.heeftRecht('cijfers') || ctx.heeftRecht('coachgesprek'),
    schrijf: recht('cijfers'),
    force: (ctx, op) => (op === 'insert'
      ? { school_id: ctx.school, ingevoerd_door: ctx.user?.id ?? null, ingevoerd_door_naam: ctx.naam }
      : {}),
  }),

  wijzigingen: leerlingTabel({
    lees: (ctx) => ctx.isMedewerker && (ctx.heeftRecht('planner_bekijken') || ctx.isAdmin),
    schrijf: () => false,
    readOnly: true,
  }),

  docent_rooster: {
    canRead: (ctx) => ctx.isAdmin || ctx.heeftRecht('beschikbaarheid'),
    readWhere(ctx, P) {
      const school = `${q(ctx, 'school_id')} = ${P.add(ctx.school)}`
      return ctx.isAdmin ? school : `${school} AND ${q(ctx, 'user_id')} = ${P.add(ctx.user.id)}`
    },
    canWrite: (ctx, op, row) => ctx.isAdmin || (ctx.heeftRecht('beschikbaarheid') && (!row || !row.user_id || row.user_id === ctx.user.id)),
    force: (ctx, op) => ({ updated_at: nowIso(), ...(op === 'insert' ? { school_id: ctx.school } : {}) }),
  },

  docent_vakken: {
    canRead: (ctx) => ctx.isAdmin || ctx.heeftRecht('beschikbaarheid'),
    readWhere(ctx, P) {
      const school = `${q(ctx, 'school_id')} = ${P.add(ctx.school)}`
      return ctx.isAdmin ? school : `${school} AND ${q(ctx, 'user_id')} = ${P.add(ctx.user.id)}`
    },
    canWrite: (ctx, op, row) => ctx.isAdmin || (ctx.heeftRecht('beschikbaarheid') && (!row || !row.user_id || row.user_id === ctx.user.id)),
    force: (ctx, op) => ({ updated_at: nowIso(), ...(op === 'insert' ? { school_id: ctx.school } : {}) }),
  },

  // huidig en afgesloten alleen via de functies schooljaar_* (rpc.js)
  school_years: schoolTabel({ lees: lid, schrijf: instellingen, protect: ['huidig', 'afgesloten', 'vastgelegd_op'] }),
  // Bewaarde klassen per jaar: alleen voor wie oudere jaren kan openen of leerlingen beheert
  leerling_jaren: { ...schoolTabel({ lees: (ctx) => ctx.heeftRecht('instellingen') || ctx.heeftRecht('leerlingen_beheren'), schrijf: () => false }), readOnly: true },
  school_period_types: schoolTabel({ lees: lid, schrijf: instellingen }),
  school_periods: schoolTabel({ lees: lid, schrijf: instellingen }),
  spec_days: schoolTabel({ lees: lid, schrijf: instellingen }),
  school_subjects: schoolTabel({ lees: lid, schrijf: instellingen }),
  school_features: schoolTabel({ lees: lid, schrijf: (ctx) => ctx.isAdmin }),
  toets_lengtes: schoolTabel({ lees: lid, schrijf: instellingen }),
  toetslokaal: schoolTabel({ lees: lid, schrijf: instellingen, force: (ctx) => ({ school_id: ctx.school, updated_at: nowIso() }) }),

  toets_surveillanten: schoolTabel({
    lees: (ctx) => ctx.isMedewerker && ctx.heeftRecht('toetslokaal'),
    schrijf: (ctx, op, row) => {
      if (op === 'insert') return ctx.isMedewerker && ctx.mag('toetslokaal')
      if (op === 'delete') return true    // eigen opgave, of beheerder/coördinator (zie writeWhere)
      return false
    },
    writeWhere: (ctx, P) => (ctx.isAdmin || ctx.role === 'coordinator')
      ? `${q(ctx, 'school_id')} = ${P.add(ctx.school)}`
      : `${q(ctx, 'school_id')} = ${P.add(ctx.school)} AND ${q(ctx, 'user_id')} = ${P.add(ctx.user.id)}`,
    force: (ctx, op) => (op === 'insert' ? { school_id: ctx.school, user_id: ctx.user.id, naam: ctx.naam } : {}),
  }),

  vergaderingen: schoolTabel({
    lees: recht('vergadering'),
    schrijf: recht('vergadering'),
    extraWhere: (ctx, P) => {
      const me = P.add(ctx.user.id)
      return `${q(ctx, 'soort')} = 'team' OR ${q(ctx, 'gemaakt_door')} = ${me} OR ${ctx.db.jsonHas(q(ctx, 'deelnemers'), P.add(ctx.user.id))}`
    },
    force: (ctx, op) => ({
      updated_at: nowIso(),
      ...(op === 'insert' ? { school_id: ctx.school, gemaakt_door: ctx.user.id, gemaakt_door_naam: ctx.naam } : {}),
    }),
  }),

  pta_documenten: schoolTabel({
    lees: lid,
    schrijf: (ctx, op) => op === 'delete' && instellingen(ctx),   // uploaden via /api/bestand
  }),

  // Gegenereerd via pta_opslaan; losse correcties mogen met het recht Instellingen
  pta_toetsen: schoolTabel({ lees: medewerker, schrijf: (ctx, op) => op !== 'insert' && instellingen(ctx), protect: ['document_id', 'leerjaar'] }),

  pta_status: leerlingTabel({
    lees: plannerLezen,
    schrijf: (ctx, op, row) => plannerSchrijven(ctx) && (op === 'delete' || ['gemaakt', 'plannen'].includes(row?.status)),
    force: (ctx, op) => ({ door: ctx.user?.id ?? null, updated_at: nowIso(), ...(op === 'insert' ? { school_id: ctx.school } : {}) }),
  }),

  toetsen_import: schoolTabel({ lees: plannerSchrijven, schrijf: plannerSchrijven }),

  zermelo_instellingen: schoolTabel({
    lees: instellingen, schrijf: instellingen,
    force: (ctx) => ({ school_id: ctx.school, updated_at: nowIso() }),
  }),

  zermelo_lessen: schoolTabel({ lees: medewerker, schrijf: () => false, readOnly: true }),
}

export function policyFor(table) {
  const p = POLICIES[table]
  if (!p) throw forbidden(`Onbekende tabel: ${table}`)
  return p
}

export { BEWERK_ROL }
