// Het datamodel van de weekplanning, één bron voor:
//  - de DDL voor Azure SQL (database/schema.sql, zie scripts/genereer-schema.mjs)
//  - de lokale SQLite-database voor ontwikkelen en testen
//  - de generieke data-API (welke tabellen en kolommen bestaan, welke types)
//
// Types:
//   uuid   uniqueidentifier / TEXT
//   text   nvarchar(n) (n = len, standaard 400) / TEXT
//   long   nvarchar(max) / TEXT
//   int    int / INTEGER
//   num    decimal(6,2) / REAL
//   bool   bit / INTEGER (0/1), in JSON true/false
//   date   date / TEXT 'YYYY-MM-DD'
//   time   time(0) / TEXT 'HH:MM:SS'
//   ts     datetimeoffset(3) / TEXT ISO
//   json   nvarchar(max) met JSON (arrays en objecten), in JSON als waarde
//   bin    varbinary(max) / BLOB (nooit via de generieke API)
//
// Kolomopties: pk, req (NOT NULL), def ('uuid' | 'now' | letterlijke waarde),
// len, ref: 'tabel' (foreign key, met cascade bij verwijderen tenzij refNull),
// uniq: naam (samengestelde unieke sleutel), hidden (niet via de generieke API).

export const TABLES = {
  organizations: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      name: { type: 'text', req: true },
      logo_url: { type: 'long' },            // data-URL van het logo
      school_year: { type: 'text', len: 20 },
      year_from: { type: 'date' },
      year_to: { type: 'date' },
      custom_period_label: { type: 'text', req: true, def: 'Aangepast' },
      email_domain: { type: 'text' },
      display_code_hash: { type: 'text', hidden: true },   // code voor het klasscherm
      created_at: { type: 'ts', def: 'now' },
    },
  },

  // Iedereen die met Microsoft inlogt; gekoppeld op e-mailadres.
  users: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      email: { type: 'text', req: true, len: 320, uniq: 'users_email' },
      naam: { type: 'text' },
      laatst_ingelogd: { type: 'ts' },
      wijzigingen_gezien: { type: 'ts' },    // tot wanneer het wijzigingslog is gelezen
      created_at: { type: 'ts', def: 'now' },
    },
  },

  functies: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      sleutel: { type: 'text', len: 40 },
      naam: { type: 'text', req: true },
      basis_rol: { type: 'text', req: true, def: 'coach', len: 20 },
      rechten: { type: 'json', req: true, def: '[]' },
      volgorde: { type: 'int', req: true, def: 100 },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  // Rollen: admin | coordinator | coach | docent | leerling | ouder
  user_roles: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      user_id: { type: 'uuid', req: true, ref: 'users', uniq: 'user_roles_uniek' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true, uniq: 'user_roles_uniek' },
      role: { type: 'text', req: true, len: 20 },
      subject: { type: 'text', len: 40 },
      student_id: { type: 'uuid', ref: 'students', refNull: true },
      functie_id: { type: 'uuid', ref: 'functies', refNull: true },
      created_at: { type: 'ts', def: 'now' },
    },
  },

  students: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', ref: 'organizations', noCascade: true },
      name: { type: 'text', req: true },
      klass: { type: 'text', len: 40 },
      year: { type: 'int' },
      sport: { type: 'text' },
      club: { type: 'text' },
      team: { type: 'text' },
      email: { type: 'text', len: 320 },
      user_id: { type: 'uuid', ref: 'users', refNull: true },
      pws_status: { type: 'text', len: 20 },
      pws_active: { type: 'bool', req: true, def: true },
      period_structure: { type: 'text', req: true, def: 'regulier', len: 20 },
      period_type_id: { type: 'uuid' },
      vakken: { type: 'json', def: '[]' },
      vakken_per_periode: { type: 'json', req: true, def: '{}' },
      onderwijssoort: { type: 'text', len: 40 },
      ouder_code_hash: { type: 'text', hidden: true },   // code waarmee ouders meekijken
      created_at: { type: 'ts', def: 'now' },
    },
  },

  begeleider_toegang: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      user_id: { type: 'uuid', req: true, ref: 'users' },
      klass: { type: 'text', len: 40 },
      student_id: { type: 'uuid', ref: 'students' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  classes: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      name: { type: 'text', req: true },
      created_at: { type: 'ts', def: 'now' },
    },
  },

  class_members: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      class_id: { type: 'uuid', req: true, ref: 'classes' },
      user_role_id: { type: 'uuid', req: true, ref: 'user_roles', noCascade: true },
    },
  },

  // De weekplanning zelf: één regel per leerling, dag en uur
  schedule_entries: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      student_id: { type: 'uuid', req: true, ref: 'students', uniq: 'schedule_uniek' },
      date: { type: 'date', req: true, uniq: 'schedule_uniek' },
      slot_id: { type: 'text', req: true, len: 10, uniq: 'schedule_uniek' },
      color: { type: 'text', len: 20 },
      note: { type: 'text', len: 1000 },
      toets_begin: { type: 'time' },
      toets_minuten: { type: 'int' },
      onder_kleur: { type: 'text', len: 20 },
      updated_by: { type: 'uuid' },
      updated_at: { type: 'ts', def: 'now' },
    },
  },

  default_schedules: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      student_id: { type: 'uuid', req: true, ref: 'students', uniq: 'default_uniek' },
      day_of_week: { type: 'int', req: true, uniq: 'default_uniek' },
      slot_id: { type: 'text', req: true, len: 10, uniq: 'default_uniek' },
      color: { type: 'text', req: true, len: 20 },
      updated_at: { type: 'ts', def: 'now' },
      updated_by: { type: 'uuid' },
    },
  },

  student_rooster: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      student_id: { type: 'uuid', req: true, ref: 'students' },
      day_of_week: { type: 'int', req: true },
      slot_id: { type: 'text', req: true, len: 10 },
      vak: { type: 'text', len: 40 },
      status: { type: 'text', len: 20 },
      created_at: { type: 'ts', def: 'now' },
    },
  },

  docent_rooster: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      user_id: { type: 'uuid', req: true, ref: 'users' },
      day_of_week: { type: 'int', req: true },
      slot_id: { type: 'text', req: true, len: 10 },
      status: { type: 'text', req: true, len: 20 },
      lokaal: { type: 'text', len: 40 },
      klassen: { type: 'text' },
      updated_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  docent_vakken: {
    pk: ['user_id', 'school_id'],
    cols: {
      user_id: { type: 'uuid', req: true, ref: 'users' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      vakken: { type: 'json', req: true, def: '[]' },
      updated_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  huiswerk_cards: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      student_id: { type: 'uuid', req: true, ref: 'students' },
      vak: { type: 'text', len: 40 },
      opmerking: { type: 'text', len: 2000 },
      date: { type: 'date' },
      slot_id: { type: 'text', len: 10 },
      les_bron: { type: 'text' },
      created_by: { type: 'uuid' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  school_years: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      label: { type: 'text', req: true, len: 40 },
      year_from: { type: 'date' },
      year_to: { type: 'date' },
      huidig: { type: 'bool', req: true, def: false },       // het jaar waarin de school nu werkt (één per school)
      afgesloten: { type: 'bool', req: true, def: false },   // archief: alleen bekijken
      vastgelegd_op: { type: 'ts' },                          // laatste keer dat klassen en vakken zijn bewaard
      created_at: { type: 'ts', def: 'now' },
    },
  },

  // Klas, leerjaar, onderwijssoort en vakken van een leerling in een schooljaar,
  // vastgelegd bij het starten van een nieuw jaar (zodat ze bewaard blijven)
  leerling_jaren: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      school_year_id: { type: 'uuid', req: true, ref: 'school_years', uniq: 'leerling_jaar_uniek' },
      student_id: { type: 'uuid', req: true, ref: 'students', uniq: 'leerling_jaar_uniek' },
      naam: { type: 'text' },
      klass: { type: 'text', len: 40 },
      year: { type: 'int' },
      onderwijssoort: { type: 'text', len: 40 },
      vakken: { type: 'json', def: '[]' },
      vakken_per_periode: { type: 'json', def: '{}' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
    readOnly: true,
  },

  school_period_types: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      name: { type: 'text', req: true },
      sort_order: { type: 'int', req: true, def: 0 },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  school_periods: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', ref: 'organizations' },
      period_type: { type: 'text', len: 40 },
      period_key: { type: 'text', req: true, def: 'uuid', len: 60 },
      date_from: { type: 'date' },
      date_to: { type: 'date' },
      name: { type: 'text' },
      school_year_id: { type: 'uuid', ref: 'school_years', refNull: true, noCascade: true },
      period_type_id: { type: 'uuid', ref: 'school_period_types', refNull: true, noCascade: true },
    },
  },

  spec_days: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', ref: 'organizations' },
      name: { type: 'text', req: true },
      type: { type: 'text', req: true, len: 20 },
      date_from: { type: 'date', req: true },
      date_to: { type: 'date', req: true },
      school_year_id: { type: 'uuid', ref: 'school_years', refNull: true, noCascade: true },
    },
  },

  school_subjects: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', uniq: 'subject_uniek' },
      code: { type: 'text', req: true, len: 40, uniq: 'subject_uniek' },
      enabled: { type: 'bool', req: true, def: true },
      is_custom: { type: 'bool', req: true, def: false },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  school_features: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      feature: { type: 'text', req: true, len: 60 },
      enabled: { type: 'bool', req: true, def: true },
      created_at: { type: 'ts', def: 'now' },
    },
  },

  coach_talks: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      student_id: { type: 'uuid', ref: 'students' },
      school_id: { type: 'uuid', ref: 'organizations', noCascade: true },
      talk_date: { type: 'date', req: true },
      week_key: { type: 'text', len: 20 },
      subject_results: { type: 'json' },
      coach_id: { type: 'uuid' },
      coach_name: { type: 'text' },
      wellbeing_me: { type: 'int' },
      wellbeing_sport: { type: 'int' },
      wellbeing_school: { type: 'int' },
      contract_me: { type: 'long' },
      contract_sport: { type: 'long' },
      contract_school: { type: 'long' },
      contract_overig: { type: 'long' },
      general_note: { type: 'long' },
      created_at: { type: 'ts', def: 'now' },
      updated_at: { type: 'ts', def: 'now' },
    },
  },

  vergaderingen: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      datum: { type: 'date', req: true },
      onderwerp: { type: 'text', req: true },
      notities: { type: 'long' },
      inhoud: { type: 'json', req: true, def: '{}' },
      soort: { type: 'text', req: true, def: 'team', len: 20 },
      deelnemers: { type: 'json', req: true, def: '[]' },
      gemaakt_door: { type: 'uuid' },
      gemaakt_door_naam: { type: 'text' },
      created_at: { type: 'ts', req: true, def: 'now' },
      updated_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  verlof_aanvragen: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      student_id: { type: 'uuid', req: true, ref: 'students' },
      aangevraagd_door: { type: 'uuid' },
      datum_van: { type: 'date', req: true },
      datum_tot: { type: 'date', req: true },
      hele_dag: { type: 'bool', req: true, def: true },
      slot_ids: { type: 'json' },
      vanaf_uur: { type: 'int' },
      tot_uur: { type: 'int' },
      reden: { type: 'text', req: true, len: 40 },
      toelichting: { type: 'text', len: 1000 },
      status: { type: 'text', req: true, def: 'aangevraagd', len: 20 },
      toets_herplannen: { type: 'bool', req: true, def: false },
      toets_afgerond_op: { type: 'ts' },
      beoordeeld_door: { type: 'uuid' },
      beoordeeld_door_naam: { type: 'text' },
      beoordeeld_op: { type: 'ts' },
      opmerking_begeleider: { type: 'text', len: 1000 },
      toets_verplaatst_door_naam: { type: 'text' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
    embeds: { students: 'student_id' },
  },

  // Aanwezigheid per leerling per dag. Uit de weekplanning-app komen status
  // (ok | nok | mod) en een notitie bij; aanwezig blijft voor Plan-it.
  aanwezigheid: {
    pk: ['student_id', 'datum'],
    cols: {
      student_id: { type: 'uuid', req: true, ref: 'students' },
      datum: { type: 'date', req: true },
      aanwezig: { type: 'bool', req: true },
      status: { type: 'text', len: 10 },
      notitie: { type: 'text', len: 1000 },
      door: { type: 'uuid' },
      updated_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  toetslokaal: {
    pk: ['school_id'],
    cols: {
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      plekken: { type: 'int' },
      updated_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  toets_surveillanten: {
    pk: ['school_id', 'datum', 'slot_id', 'user_id'],
    cols: {
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      datum: { type: 'date', req: true },
      slot_id: { type: 'text', req: true, len: 10 },
      user_id: { type: 'uuid', req: true, ref: 'users', noCascade: true },
      naam: { type: 'text', req: true },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  toets_lengtes: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      naam: { type: 'text', req: true },
      minuten: { type: 'int', req: true },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  pta_documenten: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      leerjaar: { type: 'text', req: true, len: 40 },
      bestandsnaam: { type: 'text', req: true },
      pad: { type: 'text', req: true },
      grootte: { type: 'int' },
      inhoud: { type: 'bin', hidden: true },
      content_type: { type: 'text', len: 100 },
      geupload_door: { type: 'uuid' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  // Toetsen uit een PTA (gegenereerd uit de PDF in pta_documenten, daarna te controleren)
  pta_toetsen: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      document_id: { type: 'uuid', req: true, ref: 'pta_documenten' },
      leerjaar: { type: 'text', req: true, len: 40 },        // T3, H5, V6 … (van het document)
      vak: { type: 'text', req: true, len: 40 },             // afkorting zoals bij de leerling: NE, WiA …
      vak_naam: { type: 'text', len: 120 },
      code: { type: 'text', req: true, len: 20 },            // SE01
      omschrijving: { type: 'text' },
      moment: { type: 'text', len: 60 },                     // "per 2 26-27"
      periode: { type: 'int' },
      dit_jaar: { type: 'bool', req: true, def: true },      // hoort bij het schooljaar van het PTA (niet al eerder gemaakt)
      weging: { type: 'num' },
      duur_minuten: { type: 'int' },
      duur_tekst: { type: 'text', len: 60 },
      wijze: { type: 'text', len: 120 },
      soort: { type: 'text', len: 60 },                      // Toets, Praktische opdracht, Handelingsdeel
      herkansbaar: { type: 'bool' },
      leerstof: { type: 'long' },
      eindtermen: { type: 'text', len: 200 },
      volgorde: { type: 'int' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  // Per leerling: wat er met een PTA-toets uit een eerder schooljaar is
  // (gemaakt = vorig jaar al gemaakt, plannen = moet nog gepland worden)
  pta_status: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      student_id: { type: 'uuid', req: true, ref: 'students', uniq: 'pta_status_uniek' },
      pta_toets_id: { type: 'uuid', req: true, ref: 'pta_toetsen', uniq: 'pta_status_uniek' },
      status: { type: 'text', req: true, len: 20 },
      door: { type: 'uuid' },
      updated_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  // ── Uit de weekplanning-app ─────────────────────────────────────────────

  // Ziekmeldingen: hele dagen
  ziekmeldingen: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      student_id: { type: 'uuid', req: true, ref: 'students' },
      van: { type: 'date', req: true },
      tot: { type: 'date' },                 // leeg = nog ziek
      toelichting: { type: 'text', len: 1000 },
      gemeld_door: { type: 'uuid' },
      gemeld_door_naam: { type: 'text' },
      gemeld_op: { type: 'ts', req: true, def: 'now' },
      beter_op: { type: 'ts' },
    },
    embeds: { students: 'student_id' },
  },

  // Cijfers die docenten invoeren (met PTA-markering en weging)
  cijfers: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      student_id: { type: 'uuid', req: true, ref: 'students' },
      vak: { type: 'text', req: true, len: 40 },
      cijfer: { type: 'text', len: 10 },          // '7,5', 'V', of leeg (alleen een notitie)
      onderwerp: { type: 'text' },
      pta: { type: 'bool', req: true, def: false },
      weging: { type: 'num', req: true, def: 1 },
      ingevoerd_door: { type: 'uuid' },
      ingevoerd_door_naam: { type: 'text' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
    embeds: { students: 'student_id' },
  },

  // Toetsen uit de Excel-import (blokschema / toetsenlijst), nog te plannen
  toetsen_import: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      student_naam: { type: 'text' },
      klas: { type: 'text', len: 40 },
      vak: { type: 'text', len: 40 },
      datum: { type: 'date' },
      tijdstip: { type: 'text', len: 40 },
      duur_minuten: { type: 'int' },
      lokaal: { type: 'text', len: 40 },
      onderwerp: { type: 'text' },
      bron: { type: 'text', len: 200 },
      status: { type: 'text', req: true, def: 'open', len: 20 },   // open | gepland | verwijderd
      student_id: { type: 'uuid', ref: 'students', noCascade: true },
      gepland_datum: { type: 'date' },
      gepland_slot: { type: 'text', len: 10 },
      // Met de hand geplande toetsen (bron 'handmatig'): leerlingen met dezelfde
      // groep_id maken samen dezelfde toets (koppelen op vak, onderwijssoort en leerjaar)
      groep_id: { type: 'uuid' },
      pta: { type: 'bool' },
      docent_email: { type: 'text', len: 320 },   // medewerker die een agenda-uitnodiging krijgt
      pta_toets_id: { type: 'uuid', ref: 'pta_toetsen', refNull: true },   // welke PTA-toets dit is
      periode: { type: 'int' },                    // toetsperiode (P1, P2 …) waarin het blokkenschema is ingelezen
      created_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  // Wijzigingslog: elke wijziging van de planning door een ander dan de leerling
  wijzigingen: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations', noCascade: true },
      student_id: { type: 'uuid', req: true, ref: 'students' },
      date: { type: 'date', req: true },
      slot_id: { type: 'text', req: true, len: 10 },
      van_kleur: { type: 'text', len: 20 },
      naar_kleur: { type: 'text', len: 20 },
      door: { type: 'uuid' },
      door_naam: { type: 'text' },
      created_at: { type: 'ts', req: true, def: 'now' },
    },
    readOnly: true,
  },

  // Zermelo-koppeling (het token staat in een app-instelling of hier, nooit in de browser)
  zermelo_instellingen: {
    pk: ['school_id'],
    cols: {
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      actief: { type: 'bool', req: true, def: false },
      portal: { type: 'text', len: 100 },
      token: { type: 'text', hidden: true },
      docenten: { type: 'json', req: true, def: '[]' },    // [{code, naam}]
      vak_map: { type: 'json', req: true, def: '{}' },
      klas_map: { type: 'json', req: true, def: '{}' },
      laatst_bijgewerkt: { type: 'ts' },
      updated_at: { type: 'ts', req: true, def: 'now' },
    },
  },

  // Lessen uit Zermelo per dag en uur (wie geeft wat, waar)
  zermelo_lessen: {
    cols: {
      id: { type: 'uuid', pk: true, def: 'uuid' },
      school_id: { type: 'uuid', req: true, ref: 'organizations' },
      datum: { type: 'date', req: true },
      slot_id: { type: 'text', req: true, len: 10 },
      docent: { type: 'text', len: 40 },
      vak: { type: 'text', len: 40 },
      groepen: { type: 'text', len: 400 },
      lokaal: { type: 'text', len: 40 },
      vervallen: { type: 'bool', req: true, def: false },
    },
    readOnly: true,
  },
}

// Indexen voor de zoekpaden die veel voorkomen
export const INDEXES = [
  ['schedule_entries', ['date', 'slot_id']],
  ['default_schedules', ['student_id']],
  ['student_rooster', ['student_id']],
  ['huiswerk_cards', ['student_id', 'date']],
  ['user_roles', ['user_id']],
  ['user_roles', ['school_id']],
  ['students', ['school_id']],
  ['students', ['user_id']],
  ['verlof_aanvragen', ['student_id']],
  ['verlof_aanvragen', ['school_id', 'status']],
  ['ziekmeldingen', ['student_id']],
  ['cijfers', ['student_id']],
  ['wijzigingen', ['school_id', 'created_at']],
  ['zermelo_lessen', ['school_id', 'datum']],
  ['coach_talks', ['student_id']],
  ['docent_rooster', ['school_id', 'day_of_week']],
  ['begeleider_toegang', ['user_id']],
  ['pta_toetsen', ['school_id', 'leerjaar']],
  ['toetsen_import', ['student_id']],
]

export function pkOf(table) {
  const t = TABLES[table]
  if (t.pk) return t.pk
  return Object.entries(t.cols).filter(([, c]) => c.pk).map(([k]) => k)
}

// Unieke sleutels per naam: { schedule_uniek: ['student_id','date','slot_id'] }
export function uniquesOf(table) {
  const out = {}
  for (const [k, c] of Object.entries(TABLES[table].cols)) {
    if (c.uniq) (out[c.uniq] ||= []).push(k)
  }
  return out
}
