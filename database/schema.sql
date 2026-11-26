-- Weekplanning — schema voor Azure SQL
-- Gegenereerd uit api/src/lib/schema.js met: npm run schema
-- Veilig om opnieuw uit te voeren: bestaande tabellen en indexen worden overgeslagen,
-- ontbrekende kolommen in bestaande tabellen worden toegevoegd.

IF OBJECT_ID(N'dbo.organizations', N'U') IS NULL
CREATE TABLE [organizations] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [name] nvarchar(400) NOT NULL,
  [logo_url] nvarchar(max) NULL,
  [school_year] nvarchar(20) NULL,
  [year_from] date NULL,
  [year_to] date NULL,
  [custom_period_label] nvarchar(400) NOT NULL DEFAULT N'Aangepast',
  [email_domain] nvarchar(400) NULL,
  [display_code_hash] nvarchar(400) NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_organizations] PRIMARY KEY ([id])
);
GO

IF OBJECT_ID(N'dbo.users', N'U') IS NULL
CREATE TABLE [users] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [email] nvarchar(320) NOT NULL,
  [naam] nvarchar(400) NULL,
  [laatst_ingelogd] datetimeoffset(3) NULL,
  [wijzigingen_gezien] datetimeoffset(3) NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_users] PRIMARY KEY ([id]),
  CONSTRAINT [users_email] UNIQUE ([email])
);
GO

IF OBJECT_ID(N'dbo.functies', N'U') IS NULL
CREATE TABLE [functies] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [sleutel] nvarchar(40) NULL,
  [naam] nvarchar(400) NOT NULL,
  [basis_rol] nvarchar(20) NOT NULL DEFAULT N'coach',
  [rechten] nvarchar(max) NOT NULL DEFAULT N'[]',
  [volgorde] int NOT NULL DEFAULT 100,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_functies] PRIMARY KEY ([id]),
  CONSTRAINT [fk_functies_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.students', N'U') IS NULL
CREATE TABLE [students] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NULL,
  [name] nvarchar(400) NOT NULL,
  [klass] nvarchar(40) NULL,
  [year] int NULL,
  [sport] nvarchar(400) NULL,
  [club] nvarchar(400) NULL,
  [team] nvarchar(400) NULL,
  [email] nvarchar(320) NULL,
  [user_id] uniqueidentifier NULL,
  [pws_status] nvarchar(20) NULL,
  [pws_active] bit NOT NULL DEFAULT 1,
  [period_structure] nvarchar(20) NOT NULL DEFAULT N'regulier',
  [period_type_id] uniqueidentifier NULL,
  [vakken] nvarchar(max) NULL DEFAULT N'[]',
  [vakken_per_periode] nvarchar(max) NOT NULL DEFAULT N'{}',
  [onderwijssoort] nvarchar(40) NULL,
  [ouder_code_hash] nvarchar(400) NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_students] PRIMARY KEY ([id]),
  CONSTRAINT [fk_students_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_students_user_id] FOREIGN KEY ([user_id]) REFERENCES [users] ([id])
);
GO

IF OBJECT_ID(N'dbo.user_roles', N'U') IS NULL
CREATE TABLE [user_roles] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [user_id] uniqueidentifier NOT NULL,
  [school_id] uniqueidentifier NOT NULL,
  [role] nvarchar(20) NOT NULL,
  [subject] nvarchar(40) NULL,
  [student_id] uniqueidentifier NULL,
  [functie_id] uniqueidentifier NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_user_roles] PRIMARY KEY ([id]),
  CONSTRAINT [user_roles_uniek] UNIQUE ([user_id], [school_id]),
  CONSTRAINT [fk_user_roles_user_id] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]),
  CONSTRAINT [fk_user_roles_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_user_roles_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id]),
  CONSTRAINT [fk_user_roles_functie_id] FOREIGN KEY ([functie_id]) REFERENCES [functies] ([id])
);
GO

IF OBJECT_ID(N'dbo.begeleider_toegang', N'U') IS NULL
CREATE TABLE [begeleider_toegang] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [user_id] uniqueidentifier NOT NULL,
  [klass] nvarchar(40) NULL,
  [student_id] uniqueidentifier NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_begeleider_toegang] PRIMARY KEY ([id]),
  CONSTRAINT [fk_begeleider_toegang_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_begeleider_toegang_user_id] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]),
  CONSTRAINT [fk_begeleider_toegang_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.classes', N'U') IS NULL
CREATE TABLE [classes] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [name] nvarchar(400) NOT NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_classes] PRIMARY KEY ([id]),
  CONSTRAINT [fk_classes_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.class_members', N'U') IS NULL
CREATE TABLE [class_members] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [class_id] uniqueidentifier NOT NULL,
  [user_role_id] uniqueidentifier NOT NULL,
  CONSTRAINT [pk_class_members] PRIMARY KEY ([id]),
  CONSTRAINT [fk_class_members_class_id] FOREIGN KEY ([class_id]) REFERENCES [classes] ([id]),
  CONSTRAINT [fk_class_members_user_role_id] FOREIGN KEY ([user_role_id]) REFERENCES [user_roles] ([id])
);
GO

IF OBJECT_ID(N'dbo.schedule_entries', N'U') IS NULL
CREATE TABLE [schedule_entries] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [student_id] uniqueidentifier NOT NULL,
  [date] date NOT NULL,
  [slot_id] nvarchar(10) NOT NULL,
  [color] nvarchar(20) NULL,
  [note] nvarchar(1000) NULL,
  [toets_begin] time(0) NULL,
  [toets_minuten] int NULL,
  [onder_kleur] nvarchar(20) NULL,
  [updated_by] uniqueidentifier NULL,
  [updated_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_schedule_entries] PRIMARY KEY ([id]),
  CONSTRAINT [schedule_uniek] UNIQUE ([student_id], [date], [slot_id]),
  CONSTRAINT [fk_schedule_entries_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.default_schedules', N'U') IS NULL
CREATE TABLE [default_schedules] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [student_id] uniqueidentifier NOT NULL,
  [day_of_week] int NOT NULL,
  [slot_id] nvarchar(10) NOT NULL,
  [color] nvarchar(20) NOT NULL,
  [updated_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  [updated_by] uniqueidentifier NULL,
  CONSTRAINT [pk_default_schedules] PRIMARY KEY ([id]),
  CONSTRAINT [default_uniek] UNIQUE ([student_id], [day_of_week], [slot_id]),
  CONSTRAINT [fk_default_schedules_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.student_rooster', N'U') IS NULL
CREATE TABLE [student_rooster] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [student_id] uniqueidentifier NOT NULL,
  [day_of_week] int NOT NULL,
  [slot_id] nvarchar(10) NOT NULL,
  [vak] nvarchar(40) NULL,
  [status] nvarchar(20) NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_student_rooster] PRIMARY KEY ([id]),
  CONSTRAINT [fk_student_rooster_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.docent_rooster', N'U') IS NULL
CREATE TABLE [docent_rooster] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [user_id] uniqueidentifier NOT NULL,
  [day_of_week] int NOT NULL,
  [slot_id] nvarchar(10) NOT NULL,
  [status] nvarchar(20) NOT NULL,
  [lokaal] nvarchar(40) NULL,
  [klassen] nvarchar(400) NULL,
  [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_docent_rooster] PRIMARY KEY ([id]),
  CONSTRAINT [fk_docent_rooster_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_docent_rooster_user_id] FOREIGN KEY ([user_id]) REFERENCES [users] ([id])
);
GO

IF OBJECT_ID(N'dbo.docent_vakken', N'U') IS NULL
CREATE TABLE [docent_vakken] (
  [user_id] uniqueidentifier NOT NULL,
  [school_id] uniqueidentifier NOT NULL,
  [vakken] nvarchar(max) NOT NULL DEFAULT N'[]',
  [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_docent_vakken] PRIMARY KEY ([user_id], [school_id]),
  CONSTRAINT [fk_docent_vakken_user_id] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]),
  CONSTRAINT [fk_docent_vakken_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.huiswerk_cards', N'U') IS NULL
CREATE TABLE [huiswerk_cards] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [student_id] uniqueidentifier NOT NULL,
  [vak] nvarchar(40) NULL,
  [opmerking] nvarchar(2000) NULL,
  [date] date NULL,
  [slot_id] nvarchar(10) NULL,
  [les_bron] nvarchar(400) NULL,
  [created_by] uniqueidentifier NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_huiswerk_cards] PRIMARY KEY ([id]),
  CONSTRAINT [fk_huiswerk_cards_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.school_years', N'U') IS NULL
CREATE TABLE [school_years] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [label] nvarchar(40) NOT NULL,
  [year_from] date NULL,
  [year_to] date NULL,
  [huidig] bit NOT NULL DEFAULT 0,
  [afgesloten] bit NOT NULL DEFAULT 0,
  [vastgelegd_op] datetimeoffset(3) NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_school_years] PRIMARY KEY ([id]),
  CONSTRAINT [fk_school_years_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.leerling_jaren', N'U') IS NULL
CREATE TABLE [leerling_jaren] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [school_year_id] uniqueidentifier NOT NULL,
  [student_id] uniqueidentifier NOT NULL,
  [naam] nvarchar(400) NULL,
  [klass] nvarchar(40) NULL,
  [year] int NULL,
  [onderwijssoort] nvarchar(40) NULL,
  [vakken] nvarchar(max) NULL DEFAULT N'[]',
  [vakken_per_periode] nvarchar(max) NULL DEFAULT N'{}',
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_leerling_jaren] PRIMARY KEY ([id]),
  CONSTRAINT [leerling_jaar_uniek] UNIQUE ([school_year_id], [student_id]),
  CONSTRAINT [fk_leerling_jaren_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_leerling_jaren_school_year_id] FOREIGN KEY ([school_year_id]) REFERENCES [school_years] ([id]),
  CONSTRAINT [fk_leerling_jaren_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.school_period_types', N'U') IS NULL
CREATE TABLE [school_period_types] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [name] nvarchar(400) NOT NULL,
  [sort_order] int NOT NULL DEFAULT 0,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_school_period_types] PRIMARY KEY ([id]),
  CONSTRAINT [fk_school_period_types_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.school_periods', N'U') IS NULL
CREATE TABLE [school_periods] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NULL,
  [period_type] nvarchar(40) NULL,
  [period_key] nvarchar(60) NOT NULL DEFAULT NEWID(),
  [date_from] date NULL,
  [date_to] date NULL,
  [name] nvarchar(400) NULL,
  [school_year_id] uniqueidentifier NULL,
  [period_type_id] uniqueidentifier NULL,
  CONSTRAINT [pk_school_periods] PRIMARY KEY ([id]),
  CONSTRAINT [fk_school_periods_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_school_periods_school_year_id] FOREIGN KEY ([school_year_id]) REFERENCES [school_years] ([id]),
  CONSTRAINT [fk_school_periods_period_type_id] FOREIGN KEY ([period_type_id]) REFERENCES [school_period_types] ([id])
);
GO

IF OBJECT_ID(N'dbo.spec_days', N'U') IS NULL
CREATE TABLE [spec_days] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NULL,
  [name] nvarchar(400) NOT NULL,
  [type] nvarchar(20) NOT NULL,
  [date_from] date NOT NULL,
  [date_to] date NOT NULL,
  [school_year_id] uniqueidentifier NULL,
  CONSTRAINT [pk_spec_days] PRIMARY KEY ([id]),
  CONSTRAINT [fk_spec_days_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_spec_days_school_year_id] FOREIGN KEY ([school_year_id]) REFERENCES [school_years] ([id])
);
GO

IF OBJECT_ID(N'dbo.school_subjects', N'U') IS NULL
CREATE TABLE [school_subjects] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [code] nvarchar(40) NOT NULL,
  [enabled] bit NOT NULL DEFAULT 1,
  [is_custom] bit NOT NULL DEFAULT 0,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_school_subjects] PRIMARY KEY ([id]),
  CONSTRAINT [subject_uniek] UNIQUE ([school_id], [code]),
  CONSTRAINT [fk_school_subjects_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.school_features', N'U') IS NULL
CREATE TABLE [school_features] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [feature] nvarchar(60) NOT NULL,
  [enabled] bit NOT NULL DEFAULT 1,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_school_features] PRIMARY KEY ([id]),
  CONSTRAINT [fk_school_features_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.coach_talks', N'U') IS NULL
CREATE TABLE [coach_talks] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [student_id] uniqueidentifier NULL,
  [school_id] uniqueidentifier NULL,
  [talk_date] date NOT NULL,
  [week_key] nvarchar(20) NULL,
  [subject_results] nvarchar(max) NULL,
  [coach_id] uniqueidentifier NULL,
  [coach_name] nvarchar(400) NULL,
  [wellbeing_me] int NULL,
  [wellbeing_sport] int NULL,
  [wellbeing_school] int NULL,
  [contract_me] nvarchar(max) NULL,
  [contract_sport] nvarchar(max) NULL,
  [contract_school] nvarchar(max) NULL,
  [contract_overig] nvarchar(max) NULL,
  [general_note] nvarchar(max) NULL,
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  [updated_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_coach_talks] PRIMARY KEY ([id]),
  CONSTRAINT [fk_coach_talks_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id]),
  CONSTRAINT [fk_coach_talks_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.vergaderingen', N'U') IS NULL
CREATE TABLE [vergaderingen] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [datum] date NOT NULL,
  [onderwerp] nvarchar(400) NOT NULL,
  [notities] nvarchar(max) NULL,
  [inhoud] nvarchar(max) NOT NULL DEFAULT N'{}',
  [soort] nvarchar(20) NOT NULL DEFAULT N'team',
  [deelnemers] nvarchar(max) NOT NULL DEFAULT N'[]',
  [gemaakt_door] uniqueidentifier NULL,
  [gemaakt_door_naam] nvarchar(400) NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_vergaderingen] PRIMARY KEY ([id]),
  CONSTRAINT [fk_vergaderingen_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.verlof_aanvragen', N'U') IS NULL
CREATE TABLE [verlof_aanvragen] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [student_id] uniqueidentifier NOT NULL,
  [aangevraagd_door] uniqueidentifier NULL,
  [datum_van] date NOT NULL,
  [datum_tot] date NOT NULL,
  [hele_dag] bit NOT NULL DEFAULT 1,
  [slot_ids] nvarchar(max) NULL,
  [vanaf_uur] int NULL,
  [tot_uur] int NULL,
  [reden] nvarchar(40) NOT NULL,
  [toelichting] nvarchar(1000) NULL,
  [status] nvarchar(20) NOT NULL DEFAULT N'aangevraagd',
  [toets_herplannen] bit NOT NULL DEFAULT 0,
  [toets_afgerond_op] datetimeoffset(3) NULL,
  [beoordeeld_door] uniqueidentifier NULL,
  [beoordeeld_door_naam] nvarchar(400) NULL,
  [beoordeeld_op] datetimeoffset(3) NULL,
  [opmerking_begeleider] nvarchar(1000) NULL,
  [toets_verplaatst_door_naam] nvarchar(400) NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_verlof_aanvragen] PRIMARY KEY ([id]),
  CONSTRAINT [fk_verlof_aanvragen_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_verlof_aanvragen_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.aanwezigheid', N'U') IS NULL
CREATE TABLE [aanwezigheid] (
  [student_id] uniqueidentifier NOT NULL,
  [datum] date NOT NULL,
  [aanwezig] bit NOT NULL,
  [status] nvarchar(10) NULL,
  [notitie] nvarchar(1000) NULL,
  [door] uniqueidentifier NULL,
  [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_aanwezigheid] PRIMARY KEY ([student_id], [datum]),
  CONSTRAINT [fk_aanwezigheid_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.toetslokaal', N'U') IS NULL
CREATE TABLE [toetslokaal] (
  [school_id] uniqueidentifier NOT NULL,
  [plekken] int NULL,
  [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_toetslokaal] PRIMARY KEY ([school_id]),
  CONSTRAINT [fk_toetslokaal_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.toets_surveillanten', N'U') IS NULL
CREATE TABLE [toets_surveillanten] (
  [school_id] uniqueidentifier NOT NULL,
  [datum] date NOT NULL,
  [slot_id] nvarchar(10) NOT NULL,
  [user_id] uniqueidentifier NOT NULL,
  [naam] nvarchar(400) NOT NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_toets_surveillanten] PRIMARY KEY ([school_id], [datum], [slot_id], [user_id]),
  CONSTRAINT [fk_toets_surveillanten_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_toets_surveillanten_user_id] FOREIGN KEY ([user_id]) REFERENCES [users] ([id])
);
GO

IF OBJECT_ID(N'dbo.toets_lengtes', N'U') IS NULL
CREATE TABLE [toets_lengtes] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [naam] nvarchar(400) NOT NULL,
  [minuten] int NOT NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_toets_lengtes] PRIMARY KEY ([id]),
  CONSTRAINT [fk_toets_lengtes_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.pta_documenten', N'U') IS NULL
CREATE TABLE [pta_documenten] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [leerjaar] nvarchar(40) NOT NULL,
  [bestandsnaam] nvarchar(400) NOT NULL,
  [pad] nvarchar(400) NOT NULL,
  [grootte] int NULL,
  [inhoud] varbinary(max) NULL,
  [content_type] nvarchar(100) NULL,
  [geupload_door] uniqueidentifier NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_pta_documenten] PRIMARY KEY ([id]),
  CONSTRAINT [fk_pta_documenten_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.pta_toetsen', N'U') IS NULL
CREATE TABLE [pta_toetsen] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [document_id] uniqueidentifier NOT NULL,
  [leerjaar] nvarchar(40) NOT NULL,
  [vak] nvarchar(40) NOT NULL,
  [vak_naam] nvarchar(120) NULL,
  [code] nvarchar(20) NOT NULL,
  [omschrijving] nvarchar(400) NULL,
  [moment] nvarchar(60) NULL,
  [periode] int NULL,
  [dit_jaar] bit NOT NULL DEFAULT 1,
  [weging] decimal(6,2) NULL,
  [duur_minuten] int NULL,
  [duur_tekst] nvarchar(60) NULL,
  [wijze] nvarchar(120) NULL,
  [soort] nvarchar(60) NULL,
  [herkansbaar] bit NULL,
  [leerstof] nvarchar(max) NULL,
  [eindtermen] nvarchar(200) NULL,
  [volgorde] int NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_pta_toetsen] PRIMARY KEY ([id]),
  CONSTRAINT [fk_pta_toetsen_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_pta_toetsen_document_id] FOREIGN KEY ([document_id]) REFERENCES [pta_documenten] ([id])
);
GO

IF OBJECT_ID(N'dbo.pta_status', N'U') IS NULL
CREATE TABLE [pta_status] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [student_id] uniqueidentifier NOT NULL,
  [pta_toets_id] uniqueidentifier NOT NULL,
  [status] nvarchar(20) NOT NULL,
  [door] uniqueidentifier NULL,
  [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_pta_status] PRIMARY KEY ([id]),
  CONSTRAINT [pta_status_uniek] UNIQUE ([student_id], [pta_toets_id]),
  CONSTRAINT [fk_pta_status_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_pta_status_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id]),
  CONSTRAINT [fk_pta_status_pta_toets_id] FOREIGN KEY ([pta_toets_id]) REFERENCES [pta_toetsen] ([id])
);
GO

IF OBJECT_ID(N'dbo.ziekmeldingen', N'U') IS NULL
CREATE TABLE [ziekmeldingen] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [student_id] uniqueidentifier NOT NULL,
  [van] date NOT NULL,
  [tot] date NULL,
  [toelichting] nvarchar(1000) NULL,
  [gemeld_door] uniqueidentifier NULL,
  [gemeld_door_naam] nvarchar(400) NULL,
  [gemeld_op] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  [beter_op] datetimeoffset(3) NULL,
  CONSTRAINT [pk_ziekmeldingen] PRIMARY KEY ([id]),
  CONSTRAINT [fk_ziekmeldingen_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_ziekmeldingen_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.cijfers', N'U') IS NULL
CREATE TABLE [cijfers] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [student_id] uniqueidentifier NOT NULL,
  [vak] nvarchar(40) NOT NULL,
  [cijfer] nvarchar(10) NULL,
  [onderwerp] nvarchar(400) NULL,
  [pta] bit NOT NULL DEFAULT 0,
  [weging] decimal(6,2) NOT NULL DEFAULT 1,
  [ingevoerd_door] uniqueidentifier NULL,
  [ingevoerd_door_naam] nvarchar(400) NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_cijfers] PRIMARY KEY ([id]),
  CONSTRAINT [fk_cijfers_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_cijfers_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.toetsen_import', N'U') IS NULL
CREATE TABLE [toetsen_import] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [student_naam] nvarchar(400) NULL,
  [klas] nvarchar(40) NULL,
  [vak] nvarchar(40) NULL,
  [datum] date NULL,
  [tijdstip] nvarchar(40) NULL,
  [duur_minuten] int NULL,
  [lokaal] nvarchar(40) NULL,
  [onderwerp] nvarchar(400) NULL,
  [bron] nvarchar(200) NULL,
  [status] nvarchar(20) NOT NULL DEFAULT N'open',
  [student_id] uniqueidentifier NULL,
  [gepland_datum] date NULL,
  [gepland_slot] nvarchar(10) NULL,
  [groep_id] uniqueidentifier NULL,
  [pta] bit NULL,
  [docent_email] nvarchar(320) NULL,
  [pta_toets_id] uniqueidentifier NULL,
  [periode] int NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_toetsen_import] PRIMARY KEY ([id]),
  CONSTRAINT [fk_toetsen_import_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_toetsen_import_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id]),
  CONSTRAINT [fk_toetsen_import_pta_toets_id] FOREIGN KEY ([pta_toets_id]) REFERENCES [pta_toetsen] ([id])
);
GO

IF OBJECT_ID(N'dbo.wijzigingen', N'U') IS NULL
CREATE TABLE [wijzigingen] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [student_id] uniqueidentifier NOT NULL,
  [date] date NOT NULL,
  [slot_id] nvarchar(10) NOT NULL,
  [van_kleur] nvarchar(20) NULL,
  [naar_kleur] nvarchar(20) NULL,
  [door] uniqueidentifier NULL,
  [door_naam] nvarchar(400) NULL,
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_wijzigingen] PRIMARY KEY ([id]),
  CONSTRAINT [fk_wijzigingen_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_wijzigingen_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
);
GO

IF OBJECT_ID(N'dbo.zermelo_instellingen', N'U') IS NULL
CREATE TABLE [zermelo_instellingen] (
  [school_id] uniqueidentifier NOT NULL,
  [actief] bit NOT NULL DEFAULT 0,
  [portal] nvarchar(100) NULL,
  [token] nvarchar(400) NULL,
  [docenten] nvarchar(max) NOT NULL DEFAULT N'[]',
  [vak_map] nvarchar(max) NOT NULL DEFAULT N'{}',
  [klas_map] nvarchar(max) NOT NULL DEFAULT N'{}',
  [laatst_bijgewerkt] datetimeoffset(3) NULL,
  [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_zermelo_instellingen] PRIMARY KEY ([school_id]),
  CONSTRAINT [fk_zermelo_instellingen_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF OBJECT_ID(N'dbo.zermelo_lessen', N'U') IS NULL
CREATE TABLE [zermelo_lessen] (
  [id] uniqueidentifier NOT NULL DEFAULT NEWID(),
  [school_id] uniqueidentifier NOT NULL,
  [datum] date NOT NULL,
  [slot_id] nvarchar(10) NOT NULL,
  [docent] nvarchar(40) NULL,
  [vak] nvarchar(40) NULL,
  [groepen] nvarchar(400) NULL,
  [lokaal] nvarchar(40) NULL,
  [vervallen] bit NOT NULL DEFAULT 0,
  CONSTRAINT [pk_zermelo_lessen] PRIMARY KEY ([id]),
  CONSTRAINT [fk_zermelo_lessen_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
);
GO

IF COL_LENGTH(N'dbo.organizations', N'name') IS NULL
ALTER TABLE [organizations] ADD [name] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.organizations', N'logo_url') IS NULL
ALTER TABLE [organizations] ADD [logo_url] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.organizations', N'school_year') IS NULL
ALTER TABLE [organizations] ADD [school_year] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.organizations', N'year_from') IS NULL
ALTER TABLE [organizations] ADD [year_from] date NULL;
GO

IF COL_LENGTH(N'dbo.organizations', N'year_to') IS NULL
ALTER TABLE [organizations] ADD [year_to] date NULL;
GO

IF COL_LENGTH(N'dbo.organizations', N'custom_period_label') IS NULL
ALTER TABLE [organizations] ADD [custom_period_label] nvarchar(400) NOT NULL DEFAULT N'Aangepast';
GO

IF COL_LENGTH(N'dbo.organizations', N'email_domain') IS NULL
ALTER TABLE [organizations] ADD [email_domain] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.organizations', N'display_code_hash') IS NULL
ALTER TABLE [organizations] ADD [display_code_hash] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.organizations', N'created_at') IS NULL
ALTER TABLE [organizations] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.users', N'email') IS NULL
ALTER TABLE [users] ADD [email] nvarchar(320) NULL;
GO

IF COL_LENGTH(N'dbo.users', N'naam') IS NULL
ALTER TABLE [users] ADD [naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.users', N'laatst_ingelogd') IS NULL
ALTER TABLE [users] ADD [laatst_ingelogd] datetimeoffset(3) NULL;
GO

IF COL_LENGTH(N'dbo.users', N'wijzigingen_gezien') IS NULL
ALTER TABLE [users] ADD [wijzigingen_gezien] datetimeoffset(3) NULL;
GO

IF COL_LENGTH(N'dbo.users', N'created_at') IS NULL
ALTER TABLE [users] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.functies', N'school_id') IS NULL
ALTER TABLE [functies] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.functies', N'sleutel') IS NULL
ALTER TABLE [functies] ADD [sleutel] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.functies', N'naam') IS NULL
ALTER TABLE [functies] ADD [naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.functies', N'basis_rol') IS NULL
ALTER TABLE [functies] ADD [basis_rol] nvarchar(20) NOT NULL DEFAULT N'coach';
GO

IF COL_LENGTH(N'dbo.functies', N'rechten') IS NULL
ALTER TABLE [functies] ADD [rechten] nvarchar(max) NOT NULL DEFAULT N'[]';
GO

IF COL_LENGTH(N'dbo.functies', N'volgorde') IS NULL
ALTER TABLE [functies] ADD [volgorde] int NOT NULL DEFAULT 100;
GO

IF COL_LENGTH(N'dbo.functies', N'created_at') IS NULL
ALTER TABLE [functies] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.students', N'school_id') IS NULL
ALTER TABLE [students] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.students', N'name') IS NULL
ALTER TABLE [students] ADD [name] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'klass') IS NULL
ALTER TABLE [students] ADD [klass] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'year') IS NULL
ALTER TABLE [students] ADD [year] int NULL;
GO

IF COL_LENGTH(N'dbo.students', N'sport') IS NULL
ALTER TABLE [students] ADD [sport] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'club') IS NULL
ALTER TABLE [students] ADD [club] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'team') IS NULL
ALTER TABLE [students] ADD [team] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'email') IS NULL
ALTER TABLE [students] ADD [email] nvarchar(320) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'user_id') IS NULL
ALTER TABLE [students] ADD [user_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.students', N'pws_status') IS NULL
ALTER TABLE [students] ADD [pws_status] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'pws_active') IS NULL
ALTER TABLE [students] ADD [pws_active] bit NOT NULL DEFAULT 1;
GO

IF COL_LENGTH(N'dbo.students', N'period_structure') IS NULL
ALTER TABLE [students] ADD [period_structure] nvarchar(20) NOT NULL DEFAULT N'regulier';
GO

IF COL_LENGTH(N'dbo.students', N'period_type_id') IS NULL
ALTER TABLE [students] ADD [period_type_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.students', N'vakken') IS NULL
ALTER TABLE [students] ADD [vakken] nvarchar(max) NULL DEFAULT N'[]';
GO

IF COL_LENGTH(N'dbo.students', N'vakken_per_periode') IS NULL
ALTER TABLE [students] ADD [vakken_per_periode] nvarchar(max) NOT NULL DEFAULT N'{}';
GO

IF COL_LENGTH(N'dbo.students', N'onderwijssoort') IS NULL
ALTER TABLE [students] ADD [onderwijssoort] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'ouder_code_hash') IS NULL
ALTER TABLE [students] ADD [ouder_code_hash] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.students', N'created_at') IS NULL
ALTER TABLE [students] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.user_roles', N'user_id') IS NULL
ALTER TABLE [user_roles] ADD [user_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.user_roles', N'school_id') IS NULL
ALTER TABLE [user_roles] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.user_roles', N'role') IS NULL
ALTER TABLE [user_roles] ADD [role] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.user_roles', N'subject') IS NULL
ALTER TABLE [user_roles] ADD [subject] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.user_roles', N'student_id') IS NULL
ALTER TABLE [user_roles] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.user_roles', N'functie_id') IS NULL
ALTER TABLE [user_roles] ADD [functie_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.user_roles', N'created_at') IS NULL
ALTER TABLE [user_roles] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.begeleider_toegang', N'school_id') IS NULL
ALTER TABLE [begeleider_toegang] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.begeleider_toegang', N'user_id') IS NULL
ALTER TABLE [begeleider_toegang] ADD [user_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.begeleider_toegang', N'klass') IS NULL
ALTER TABLE [begeleider_toegang] ADD [klass] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.begeleider_toegang', N'student_id') IS NULL
ALTER TABLE [begeleider_toegang] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.begeleider_toegang', N'created_at') IS NULL
ALTER TABLE [begeleider_toegang] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.classes', N'school_id') IS NULL
ALTER TABLE [classes] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.classes', N'name') IS NULL
ALTER TABLE [classes] ADD [name] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.classes', N'created_at') IS NULL
ALTER TABLE [classes] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.class_members', N'class_id') IS NULL
ALTER TABLE [class_members] ADD [class_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.class_members', N'user_role_id') IS NULL
ALTER TABLE [class_members] ADD [user_role_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'student_id') IS NULL
ALTER TABLE [schedule_entries] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'date') IS NULL
ALTER TABLE [schedule_entries] ADD [date] date NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'slot_id') IS NULL
ALTER TABLE [schedule_entries] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'color') IS NULL
ALTER TABLE [schedule_entries] ADD [color] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'note') IS NULL
ALTER TABLE [schedule_entries] ADD [note] nvarchar(1000) NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'toets_begin') IS NULL
ALTER TABLE [schedule_entries] ADD [toets_begin] time(0) NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'toets_minuten') IS NULL
ALTER TABLE [schedule_entries] ADD [toets_minuten] int NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'onder_kleur') IS NULL
ALTER TABLE [schedule_entries] ADD [onder_kleur] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'updated_by') IS NULL
ALTER TABLE [schedule_entries] ADD [updated_by] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.schedule_entries', N'updated_at') IS NULL
ALTER TABLE [schedule_entries] ADD [updated_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.default_schedules', N'student_id') IS NULL
ALTER TABLE [default_schedules] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.default_schedules', N'day_of_week') IS NULL
ALTER TABLE [default_schedules] ADD [day_of_week] int NULL;
GO

IF COL_LENGTH(N'dbo.default_schedules', N'slot_id') IS NULL
ALTER TABLE [default_schedules] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.default_schedules', N'color') IS NULL
ALTER TABLE [default_schedules] ADD [color] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.default_schedules', N'updated_at') IS NULL
ALTER TABLE [default_schedules] ADD [updated_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.default_schedules', N'updated_by') IS NULL
ALTER TABLE [default_schedules] ADD [updated_by] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.student_rooster', N'student_id') IS NULL
ALTER TABLE [student_rooster] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.student_rooster', N'day_of_week') IS NULL
ALTER TABLE [student_rooster] ADD [day_of_week] int NULL;
GO

IF COL_LENGTH(N'dbo.student_rooster', N'slot_id') IS NULL
ALTER TABLE [student_rooster] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.student_rooster', N'vak') IS NULL
ALTER TABLE [student_rooster] ADD [vak] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.student_rooster', N'status') IS NULL
ALTER TABLE [student_rooster] ADD [status] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.student_rooster', N'created_at') IS NULL
ALTER TABLE [student_rooster] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'school_id') IS NULL
ALTER TABLE [docent_rooster] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'user_id') IS NULL
ALTER TABLE [docent_rooster] ADD [user_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'day_of_week') IS NULL
ALTER TABLE [docent_rooster] ADD [day_of_week] int NULL;
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'slot_id') IS NULL
ALTER TABLE [docent_rooster] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'status') IS NULL
ALTER TABLE [docent_rooster] ADD [status] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'lokaal') IS NULL
ALTER TABLE [docent_rooster] ADD [lokaal] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'klassen') IS NULL
ALTER TABLE [docent_rooster] ADD [klassen] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.docent_rooster', N'updated_at') IS NULL
ALTER TABLE [docent_rooster] ADD [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.docent_vakken', N'user_id') IS NULL
ALTER TABLE [docent_vakken] ADD [user_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.docent_vakken', N'school_id') IS NULL
ALTER TABLE [docent_vakken] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.docent_vakken', N'vakken') IS NULL
ALTER TABLE [docent_vakken] ADD [vakken] nvarchar(max) NOT NULL DEFAULT N'[]';
GO

IF COL_LENGTH(N'dbo.docent_vakken', N'updated_at') IS NULL
ALTER TABLE [docent_vakken] ADD [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'student_id') IS NULL
ALTER TABLE [huiswerk_cards] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'vak') IS NULL
ALTER TABLE [huiswerk_cards] ADD [vak] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'opmerking') IS NULL
ALTER TABLE [huiswerk_cards] ADD [opmerking] nvarchar(2000) NULL;
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'date') IS NULL
ALTER TABLE [huiswerk_cards] ADD [date] date NULL;
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'slot_id') IS NULL
ALTER TABLE [huiswerk_cards] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'les_bron') IS NULL
ALTER TABLE [huiswerk_cards] ADD [les_bron] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'created_by') IS NULL
ALTER TABLE [huiswerk_cards] ADD [created_by] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.huiswerk_cards', N'created_at') IS NULL
ALTER TABLE [huiswerk_cards] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.school_years', N'school_id') IS NULL
ALTER TABLE [school_years] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.school_years', N'label') IS NULL
ALTER TABLE [school_years] ADD [label] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.school_years', N'year_from') IS NULL
ALTER TABLE [school_years] ADD [year_from] date NULL;
GO

IF COL_LENGTH(N'dbo.school_years', N'year_to') IS NULL
ALTER TABLE [school_years] ADD [year_to] date NULL;
GO

IF COL_LENGTH(N'dbo.school_years', N'huidig') IS NULL
ALTER TABLE [school_years] ADD [huidig] bit NOT NULL DEFAULT 0;
GO

IF COL_LENGTH(N'dbo.school_years', N'afgesloten') IS NULL
ALTER TABLE [school_years] ADD [afgesloten] bit NOT NULL DEFAULT 0;
GO

IF COL_LENGTH(N'dbo.school_years', N'vastgelegd_op') IS NULL
ALTER TABLE [school_years] ADD [vastgelegd_op] datetimeoffset(3) NULL;
GO

IF COL_LENGTH(N'dbo.school_years', N'created_at') IS NULL
ALTER TABLE [school_years] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'school_id') IS NULL
ALTER TABLE [leerling_jaren] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'school_year_id') IS NULL
ALTER TABLE [leerling_jaren] ADD [school_year_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'student_id') IS NULL
ALTER TABLE [leerling_jaren] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'naam') IS NULL
ALTER TABLE [leerling_jaren] ADD [naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'klass') IS NULL
ALTER TABLE [leerling_jaren] ADD [klass] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'year') IS NULL
ALTER TABLE [leerling_jaren] ADD [year] int NULL;
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'onderwijssoort') IS NULL
ALTER TABLE [leerling_jaren] ADD [onderwijssoort] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'vakken') IS NULL
ALTER TABLE [leerling_jaren] ADD [vakken] nvarchar(max) NULL DEFAULT N'[]';
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'vakken_per_periode') IS NULL
ALTER TABLE [leerling_jaren] ADD [vakken_per_periode] nvarchar(max) NULL DEFAULT N'{}';
GO

IF COL_LENGTH(N'dbo.leerling_jaren', N'created_at') IS NULL
ALTER TABLE [leerling_jaren] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.school_period_types', N'school_id') IS NULL
ALTER TABLE [school_period_types] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.school_period_types', N'name') IS NULL
ALTER TABLE [school_period_types] ADD [name] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.school_period_types', N'sort_order') IS NULL
ALTER TABLE [school_period_types] ADD [sort_order] int NOT NULL DEFAULT 0;
GO

IF COL_LENGTH(N'dbo.school_period_types', N'created_at') IS NULL
ALTER TABLE [school_period_types] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.school_periods', N'school_id') IS NULL
ALTER TABLE [school_periods] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.school_periods', N'period_type') IS NULL
ALTER TABLE [school_periods] ADD [period_type] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.school_periods', N'period_key') IS NULL
ALTER TABLE [school_periods] ADD [period_key] nvarchar(60) NULL;
GO

IF COL_LENGTH(N'dbo.school_periods', N'date_from') IS NULL
ALTER TABLE [school_periods] ADD [date_from] date NULL;
GO

IF COL_LENGTH(N'dbo.school_periods', N'date_to') IS NULL
ALTER TABLE [school_periods] ADD [date_to] date NULL;
GO

IF COL_LENGTH(N'dbo.school_periods', N'name') IS NULL
ALTER TABLE [school_periods] ADD [name] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.school_periods', N'school_year_id') IS NULL
ALTER TABLE [school_periods] ADD [school_year_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.school_periods', N'period_type_id') IS NULL
ALTER TABLE [school_periods] ADD [period_type_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.spec_days', N'school_id') IS NULL
ALTER TABLE [spec_days] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.spec_days', N'name') IS NULL
ALTER TABLE [spec_days] ADD [name] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.spec_days', N'type') IS NULL
ALTER TABLE [spec_days] ADD [type] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.spec_days', N'date_from') IS NULL
ALTER TABLE [spec_days] ADD [date_from] date NULL;
GO

IF COL_LENGTH(N'dbo.spec_days', N'date_to') IS NULL
ALTER TABLE [spec_days] ADD [date_to] date NULL;
GO

IF COL_LENGTH(N'dbo.spec_days', N'school_year_id') IS NULL
ALTER TABLE [spec_days] ADD [school_year_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.school_subjects', N'school_id') IS NULL
ALTER TABLE [school_subjects] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.school_subjects', N'code') IS NULL
ALTER TABLE [school_subjects] ADD [code] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.school_subjects', N'enabled') IS NULL
ALTER TABLE [school_subjects] ADD [enabled] bit NOT NULL DEFAULT 1;
GO

IF COL_LENGTH(N'dbo.school_subjects', N'is_custom') IS NULL
ALTER TABLE [school_subjects] ADD [is_custom] bit NOT NULL DEFAULT 0;
GO

IF COL_LENGTH(N'dbo.school_subjects', N'created_at') IS NULL
ALTER TABLE [school_subjects] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.school_features', N'school_id') IS NULL
ALTER TABLE [school_features] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.school_features', N'feature') IS NULL
ALTER TABLE [school_features] ADD [feature] nvarchar(60) NULL;
GO

IF COL_LENGTH(N'dbo.school_features', N'enabled') IS NULL
ALTER TABLE [school_features] ADD [enabled] bit NOT NULL DEFAULT 1;
GO

IF COL_LENGTH(N'dbo.school_features', N'created_at') IS NULL
ALTER TABLE [school_features] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.coach_talks', N'student_id') IS NULL
ALTER TABLE [coach_talks] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'school_id') IS NULL
ALTER TABLE [coach_talks] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'talk_date') IS NULL
ALTER TABLE [coach_talks] ADD [talk_date] date NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'week_key') IS NULL
ALTER TABLE [coach_talks] ADD [week_key] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'subject_results') IS NULL
ALTER TABLE [coach_talks] ADD [subject_results] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'coach_id') IS NULL
ALTER TABLE [coach_talks] ADD [coach_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'coach_name') IS NULL
ALTER TABLE [coach_talks] ADD [coach_name] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'wellbeing_me') IS NULL
ALTER TABLE [coach_talks] ADD [wellbeing_me] int NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'wellbeing_sport') IS NULL
ALTER TABLE [coach_talks] ADD [wellbeing_sport] int NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'wellbeing_school') IS NULL
ALTER TABLE [coach_talks] ADD [wellbeing_school] int NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'contract_me') IS NULL
ALTER TABLE [coach_talks] ADD [contract_me] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'contract_sport') IS NULL
ALTER TABLE [coach_talks] ADD [contract_sport] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'contract_school') IS NULL
ALTER TABLE [coach_talks] ADD [contract_school] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'contract_overig') IS NULL
ALTER TABLE [coach_talks] ADD [contract_overig] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'general_note') IS NULL
ALTER TABLE [coach_talks] ADD [general_note] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.coach_talks', N'created_at') IS NULL
ALTER TABLE [coach_talks] ADD [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.coach_talks', N'updated_at') IS NULL
ALTER TABLE [coach_talks] ADD [updated_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'school_id') IS NULL
ALTER TABLE [vergaderingen] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'datum') IS NULL
ALTER TABLE [vergaderingen] ADD [datum] date NULL;
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'onderwerp') IS NULL
ALTER TABLE [vergaderingen] ADD [onderwerp] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'notities') IS NULL
ALTER TABLE [vergaderingen] ADD [notities] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'inhoud') IS NULL
ALTER TABLE [vergaderingen] ADD [inhoud] nvarchar(max) NOT NULL DEFAULT N'{}';
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'soort') IS NULL
ALTER TABLE [vergaderingen] ADD [soort] nvarchar(20) NOT NULL DEFAULT N'team';
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'deelnemers') IS NULL
ALTER TABLE [vergaderingen] ADD [deelnemers] nvarchar(max) NOT NULL DEFAULT N'[]';
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'gemaakt_door') IS NULL
ALTER TABLE [vergaderingen] ADD [gemaakt_door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'gemaakt_door_naam') IS NULL
ALTER TABLE [vergaderingen] ADD [gemaakt_door_naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'created_at') IS NULL
ALTER TABLE [vergaderingen] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.vergaderingen', N'updated_at') IS NULL
ALTER TABLE [vergaderingen] ADD [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'school_id') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'student_id') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'aangevraagd_door') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [aangevraagd_door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'datum_van') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [datum_van] date NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'datum_tot') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [datum_tot] date NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'hele_dag') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [hele_dag] bit NOT NULL DEFAULT 1;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'slot_ids') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [slot_ids] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'vanaf_uur') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [vanaf_uur] int NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'tot_uur') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [tot_uur] int NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'reden') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [reden] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'toelichting') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [toelichting] nvarchar(1000) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'status') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [status] nvarchar(20) NOT NULL DEFAULT N'aangevraagd';
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'toets_herplannen') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [toets_herplannen] bit NOT NULL DEFAULT 0;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'toets_afgerond_op') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [toets_afgerond_op] datetimeoffset(3) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'beoordeeld_door') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [beoordeeld_door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'beoordeeld_door_naam') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [beoordeeld_door_naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'beoordeeld_op') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [beoordeeld_op] datetimeoffset(3) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'opmerking_begeleider') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [opmerking_begeleider] nvarchar(1000) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'toets_verplaatst_door_naam') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [toets_verplaatst_door_naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.verlof_aanvragen', N'created_at') IS NULL
ALTER TABLE [verlof_aanvragen] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.aanwezigheid', N'student_id') IS NULL
ALTER TABLE [aanwezigheid] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.aanwezigheid', N'datum') IS NULL
ALTER TABLE [aanwezigheid] ADD [datum] date NULL;
GO

IF COL_LENGTH(N'dbo.aanwezigheid', N'aanwezig') IS NULL
ALTER TABLE [aanwezigheid] ADD [aanwezig] bit NULL;
GO

IF COL_LENGTH(N'dbo.aanwezigheid', N'status') IS NULL
ALTER TABLE [aanwezigheid] ADD [status] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.aanwezigheid', N'notitie') IS NULL
ALTER TABLE [aanwezigheid] ADD [notitie] nvarchar(1000) NULL;
GO

IF COL_LENGTH(N'dbo.aanwezigheid', N'door') IS NULL
ALTER TABLE [aanwezigheid] ADD [door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.aanwezigheid', N'updated_at') IS NULL
ALTER TABLE [aanwezigheid] ADD [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.toetslokaal', N'school_id') IS NULL
ALTER TABLE [toetslokaal] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toetslokaal', N'plekken') IS NULL
ALTER TABLE [toetslokaal] ADD [plekken] int NULL;
GO

IF COL_LENGTH(N'dbo.toetslokaal', N'updated_at') IS NULL
ALTER TABLE [toetslokaal] ADD [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.toets_surveillanten', N'school_id') IS NULL
ALTER TABLE [toets_surveillanten] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toets_surveillanten', N'datum') IS NULL
ALTER TABLE [toets_surveillanten] ADD [datum] date NULL;
GO

IF COL_LENGTH(N'dbo.toets_surveillanten', N'slot_id') IS NULL
ALTER TABLE [toets_surveillanten] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.toets_surveillanten', N'user_id') IS NULL
ALTER TABLE [toets_surveillanten] ADD [user_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toets_surveillanten', N'naam') IS NULL
ALTER TABLE [toets_surveillanten] ADD [naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.toets_surveillanten', N'created_at') IS NULL
ALTER TABLE [toets_surveillanten] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.toets_lengtes', N'school_id') IS NULL
ALTER TABLE [toets_lengtes] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toets_lengtes', N'naam') IS NULL
ALTER TABLE [toets_lengtes] ADD [naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.toets_lengtes', N'minuten') IS NULL
ALTER TABLE [toets_lengtes] ADD [minuten] int NULL;
GO

IF COL_LENGTH(N'dbo.toets_lengtes', N'created_at') IS NULL
ALTER TABLE [toets_lengtes] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'school_id') IS NULL
ALTER TABLE [pta_documenten] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'leerjaar') IS NULL
ALTER TABLE [pta_documenten] ADD [leerjaar] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'bestandsnaam') IS NULL
ALTER TABLE [pta_documenten] ADD [bestandsnaam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'pad') IS NULL
ALTER TABLE [pta_documenten] ADD [pad] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'grootte') IS NULL
ALTER TABLE [pta_documenten] ADD [grootte] int NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'inhoud') IS NULL
ALTER TABLE [pta_documenten] ADD [inhoud] varbinary(max) NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'content_type') IS NULL
ALTER TABLE [pta_documenten] ADD [content_type] nvarchar(100) NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'geupload_door') IS NULL
ALTER TABLE [pta_documenten] ADD [geupload_door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_documenten', N'created_at') IS NULL
ALTER TABLE [pta_documenten] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'school_id') IS NULL
ALTER TABLE [pta_toetsen] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'document_id') IS NULL
ALTER TABLE [pta_toetsen] ADD [document_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'leerjaar') IS NULL
ALTER TABLE [pta_toetsen] ADD [leerjaar] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'vak') IS NULL
ALTER TABLE [pta_toetsen] ADD [vak] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'vak_naam') IS NULL
ALTER TABLE [pta_toetsen] ADD [vak_naam] nvarchar(120) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'code') IS NULL
ALTER TABLE [pta_toetsen] ADD [code] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'omschrijving') IS NULL
ALTER TABLE [pta_toetsen] ADD [omschrijving] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'moment') IS NULL
ALTER TABLE [pta_toetsen] ADD [moment] nvarchar(60) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'periode') IS NULL
ALTER TABLE [pta_toetsen] ADD [periode] int NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'dit_jaar') IS NULL
ALTER TABLE [pta_toetsen] ADD [dit_jaar] bit NOT NULL DEFAULT 1;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'weging') IS NULL
ALTER TABLE [pta_toetsen] ADD [weging] decimal(6,2) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'duur_minuten') IS NULL
ALTER TABLE [pta_toetsen] ADD [duur_minuten] int NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'duur_tekst') IS NULL
ALTER TABLE [pta_toetsen] ADD [duur_tekst] nvarchar(60) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'wijze') IS NULL
ALTER TABLE [pta_toetsen] ADD [wijze] nvarchar(120) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'soort') IS NULL
ALTER TABLE [pta_toetsen] ADD [soort] nvarchar(60) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'herkansbaar') IS NULL
ALTER TABLE [pta_toetsen] ADD [herkansbaar] bit NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'leerstof') IS NULL
ALTER TABLE [pta_toetsen] ADD [leerstof] nvarchar(max) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'eindtermen') IS NULL
ALTER TABLE [pta_toetsen] ADD [eindtermen] nvarchar(200) NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'volgorde') IS NULL
ALTER TABLE [pta_toetsen] ADD [volgorde] int NULL;
GO

IF COL_LENGTH(N'dbo.pta_toetsen', N'created_at') IS NULL
ALTER TABLE [pta_toetsen] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.pta_status', N'school_id') IS NULL
ALTER TABLE [pta_status] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_status', N'student_id') IS NULL
ALTER TABLE [pta_status] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_status', N'pta_toets_id') IS NULL
ALTER TABLE [pta_status] ADD [pta_toets_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_status', N'status') IS NULL
ALTER TABLE [pta_status] ADD [status] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.pta_status', N'door') IS NULL
ALTER TABLE [pta_status] ADD [door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.pta_status', N'updated_at') IS NULL
ALTER TABLE [pta_status] ADD [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'school_id') IS NULL
ALTER TABLE [ziekmeldingen] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'student_id') IS NULL
ALTER TABLE [ziekmeldingen] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'van') IS NULL
ALTER TABLE [ziekmeldingen] ADD [van] date NULL;
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'tot') IS NULL
ALTER TABLE [ziekmeldingen] ADD [tot] date NULL;
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'toelichting') IS NULL
ALTER TABLE [ziekmeldingen] ADD [toelichting] nvarchar(1000) NULL;
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'gemeld_door') IS NULL
ALTER TABLE [ziekmeldingen] ADD [gemeld_door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'gemeld_door_naam') IS NULL
ALTER TABLE [ziekmeldingen] ADD [gemeld_door_naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'gemeld_op') IS NULL
ALTER TABLE [ziekmeldingen] ADD [gemeld_op] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.ziekmeldingen', N'beter_op') IS NULL
ALTER TABLE [ziekmeldingen] ADD [beter_op] datetimeoffset(3) NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'school_id') IS NULL
ALTER TABLE [cijfers] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'student_id') IS NULL
ALTER TABLE [cijfers] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'vak') IS NULL
ALTER TABLE [cijfers] ADD [vak] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'cijfer') IS NULL
ALTER TABLE [cijfers] ADD [cijfer] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'onderwerp') IS NULL
ALTER TABLE [cijfers] ADD [onderwerp] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'pta') IS NULL
ALTER TABLE [cijfers] ADD [pta] bit NOT NULL DEFAULT 0;
GO

IF COL_LENGTH(N'dbo.cijfers', N'weging') IS NULL
ALTER TABLE [cijfers] ADD [weging] decimal(6,2) NOT NULL DEFAULT 1;
GO

IF COL_LENGTH(N'dbo.cijfers', N'ingevoerd_door') IS NULL
ALTER TABLE [cijfers] ADD [ingevoerd_door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'ingevoerd_door_naam') IS NULL
ALTER TABLE [cijfers] ADD [ingevoerd_door_naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.cijfers', N'created_at') IS NULL
ALTER TABLE [cijfers] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'school_id') IS NULL
ALTER TABLE [toetsen_import] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'student_naam') IS NULL
ALTER TABLE [toetsen_import] ADD [student_naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'klas') IS NULL
ALTER TABLE [toetsen_import] ADD [klas] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'vak') IS NULL
ALTER TABLE [toetsen_import] ADD [vak] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'datum') IS NULL
ALTER TABLE [toetsen_import] ADD [datum] date NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'tijdstip') IS NULL
ALTER TABLE [toetsen_import] ADD [tijdstip] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'duur_minuten') IS NULL
ALTER TABLE [toetsen_import] ADD [duur_minuten] int NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'lokaal') IS NULL
ALTER TABLE [toetsen_import] ADD [lokaal] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'onderwerp') IS NULL
ALTER TABLE [toetsen_import] ADD [onderwerp] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'bron') IS NULL
ALTER TABLE [toetsen_import] ADD [bron] nvarchar(200) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'status') IS NULL
ALTER TABLE [toetsen_import] ADD [status] nvarchar(20) NOT NULL DEFAULT N'open';
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'student_id') IS NULL
ALTER TABLE [toetsen_import] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'gepland_datum') IS NULL
ALTER TABLE [toetsen_import] ADD [gepland_datum] date NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'gepland_slot') IS NULL
ALTER TABLE [toetsen_import] ADD [gepland_slot] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'groep_id') IS NULL
ALTER TABLE [toetsen_import] ADD [groep_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'pta') IS NULL
ALTER TABLE [toetsen_import] ADD [pta] bit NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'docent_email') IS NULL
ALTER TABLE [toetsen_import] ADD [docent_email] nvarchar(320) NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'pta_toets_id') IS NULL
ALTER TABLE [toetsen_import] ADD [pta_toets_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'periode') IS NULL
ALTER TABLE [toetsen_import] ADD [periode] int NULL;
GO

IF COL_LENGTH(N'dbo.toetsen_import', N'created_at') IS NULL
ALTER TABLE [toetsen_import] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'school_id') IS NULL
ALTER TABLE [wijzigingen] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'student_id') IS NULL
ALTER TABLE [wijzigingen] ADD [student_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'date') IS NULL
ALTER TABLE [wijzigingen] ADD [date] date NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'slot_id') IS NULL
ALTER TABLE [wijzigingen] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'van_kleur') IS NULL
ALTER TABLE [wijzigingen] ADD [van_kleur] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'naar_kleur') IS NULL
ALTER TABLE [wijzigingen] ADD [naar_kleur] nvarchar(20) NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'door') IS NULL
ALTER TABLE [wijzigingen] ADD [door] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'door_naam') IS NULL
ALTER TABLE [wijzigingen] ADD [door_naam] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.wijzigingen', N'created_at') IS NULL
ALTER TABLE [wijzigingen] ADD [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'school_id') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'actief') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [actief] bit NOT NULL DEFAULT 0;
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'portal') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [portal] nvarchar(100) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'token') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [token] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'docenten') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [docenten] nvarchar(max) NOT NULL DEFAULT N'[]';
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'vak_map') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [vak_map] nvarchar(max) NOT NULL DEFAULT N'{}';
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'klas_map') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [klas_map] nvarchar(max) NOT NULL DEFAULT N'{}';
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'laatst_bijgewerkt') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [laatst_bijgewerkt] datetimeoffset(3) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_instellingen', N'updated_at') IS NULL
ALTER TABLE [zermelo_instellingen] ADD [updated_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET();
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'school_id') IS NULL
ALTER TABLE [zermelo_lessen] ADD [school_id] uniqueidentifier NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'datum') IS NULL
ALTER TABLE [zermelo_lessen] ADD [datum] date NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'slot_id') IS NULL
ALTER TABLE [zermelo_lessen] ADD [slot_id] nvarchar(10) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'docent') IS NULL
ALTER TABLE [zermelo_lessen] ADD [docent] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'vak') IS NULL
ALTER TABLE [zermelo_lessen] ADD [vak] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'groepen') IS NULL
ALTER TABLE [zermelo_lessen] ADD [groepen] nvarchar(400) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'lokaal') IS NULL
ALTER TABLE [zermelo_lessen] ADD [lokaal] nvarchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.zermelo_lessen', N'vervallen') IS NULL
ALTER TABLE [zermelo_lessen] ADD [vervallen] bit NOT NULL DEFAULT 0;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_schedule_entries_date_slot_id')
CREATE INDEX [ix_schedule_entries_date_slot_id] ON [schedule_entries] ([date], [slot_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_default_schedules_student_id')
CREATE INDEX [ix_default_schedules_student_id] ON [default_schedules] ([student_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_student_rooster_student_id')
CREATE INDEX [ix_student_rooster_student_id] ON [student_rooster] ([student_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_huiswerk_cards_student_id_date')
CREATE INDEX [ix_huiswerk_cards_student_id_date] ON [huiswerk_cards] ([student_id], [date]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_user_roles_user_id')
CREATE INDEX [ix_user_roles_user_id] ON [user_roles] ([user_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_user_roles_school_id')
CREATE INDEX [ix_user_roles_school_id] ON [user_roles] ([school_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_students_school_id')
CREATE INDEX [ix_students_school_id] ON [students] ([school_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_students_user_id')
CREATE INDEX [ix_students_user_id] ON [students] ([user_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_verlof_aanvragen_student_id')
CREATE INDEX [ix_verlof_aanvragen_student_id] ON [verlof_aanvragen] ([student_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_verlof_aanvragen_school_id_status')
CREATE INDEX [ix_verlof_aanvragen_school_id_status] ON [verlof_aanvragen] ([school_id], [status]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_ziekmeldingen_student_id')
CREATE INDEX [ix_ziekmeldingen_student_id] ON [ziekmeldingen] ([student_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_cijfers_student_id')
CREATE INDEX [ix_cijfers_student_id] ON [cijfers] ([student_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_wijzigingen_school_id_created_at')
CREATE INDEX [ix_wijzigingen_school_id_created_at] ON [wijzigingen] ([school_id], [created_at]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_zermelo_lessen_school_id_datum')
CREATE INDEX [ix_zermelo_lessen_school_id_datum] ON [zermelo_lessen] ([school_id], [datum]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_coach_talks_student_id')
CREATE INDEX [ix_coach_talks_student_id] ON [coach_talks] ([student_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_docent_rooster_school_id_day_of_week')
CREATE INDEX [ix_docent_rooster_school_id_day_of_week] ON [docent_rooster] ([school_id], [day_of_week]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_begeleider_toegang_user_id')
CREATE INDEX [ix_begeleider_toegang_user_id] ON [begeleider_toegang] ([user_id]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_pta_toetsen_school_id_leerjaar')
CREATE INDEX [ix_pta_toetsen_school_id_leerjaar] ON [pta_toetsen] ([school_id], [leerjaar]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_toetsen_import_student_id')
CREATE INDEX [ix_toetsen_import_student_id] ON [toetsen_import] ([student_id]);
GO
