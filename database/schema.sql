-- Weekplanning — schema voor Azure SQL
-- Gegenereerd uit api/src/lib/schema.js met: npm run schema
-- Veilig om opnieuw uit te voeren: bestaande tabellen en indexen worden overgeslagen.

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
  [created_at] datetimeoffset(3) NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_school_years] PRIMARY KEY ([id]),
  CONSTRAINT [fk_school_years_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id])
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
  [created_at] datetimeoffset(3) NOT NULL DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT [pk_toetsen_import] PRIMARY KEY ([id]),
  CONSTRAINT [fk_toetsen_import_school_id] FOREIGN KEY ([school_id]) REFERENCES [organizations] ([id]),
  CONSTRAINT [fk_toetsen_import_student_id] FOREIGN KEY ([student_id]) REFERENCES [students] ([id])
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
