# Topsport-Planner

De opvolger van de weekplanning-app (losse HTML met een SharePoint-lijst als opslag).
Het uiterlijk is dat van 2Scool Plan-it; de gegevens staan in **Azure SQL**.

| Onderdeel | Techniek | Map |
|---|---|---|
| Frontend | React + Vite (Plan-it-pagina's) | `src/` |
| API | Azure Functions, Node 22 | `api/` |
| Database | Azure SQL (lokaal: SQLite) | `database/schema.sql` |
| Hosting en inloggen | Azure Static Web Apps, Microsoft (Entra ID) | `staticwebapp.config.json` |

## Wat zit erin

Alles uit Plan-it (Plan-it-onderdeel) en alles uit de weekplanning-app:

- **Planner** per leerling: week, maand en 6 weken, standaardrooster, opmerkingen, toetsen (met begintijd en duur), PWS, huiswerk, printen
- **Dashboard**: toetsen vandaag, aanwezigheid per lesuur, docenten per lesuur, verlof, **ziekmeldingen**
- **Verlof**: aanvragen (leerling) of direct invoeren (begeleider), beoordelen, toetsen herplannen
- **Toetslokaal** met maximum aantal plekken en surveillanten
- **Toetsen importeren** uit Excel (lijst of blokkenschema) en met één klik inplannen
- **Toetsmail** naar leerling en docent, met agendabestand of een **echte Outlook-uitnodiging**
- **Aanwezigheid** per dag (aanwezig / afwezig / wijziging) met Excel-export over het schooljaar
- **Cijfers** met PTA-markering, weging en gewogen gemiddelde
- **Coachgesprek** en **vergadering**
- **Wijzigingslog**: elke planningswijziging door een medewerker, met "nieuw sinds je laatste bezoek"
- **Zermelo**: lessen van gekozen docenten in de planner (de server ververst elk uur)
- **Klasscherm** (code) en **ouders** (code per leerling)
- **Rollen en rechten** per functie, toegang per klas of leerling

## Hoe het werkt

- De browser praat nooit rechtstreeks met de database. Alles gaat via `/api`, en
  de API controleert bij elke vraag wie je bent en wat je mag (`api/src/lib/policies.js`).
- Inloggen gaat met het Microsoft-schoolaccount. Wie inlogt, wordt op e-mailadres
  gekoppeld aan een rol. Iemand zonder rol ziet alleen "nog geen toegang".
- Gelijktijdig werken is geen probleem meer: elke cel van de planning is een eigen
  rij in de database, in plaats van één groot JSON-blok per onderdeel.

## Lokaal draaien

Vereist: Node 22 of nieuwer.

```bash
npm install
cd api && npm install && cd ..
npm run dev:api      # API op http://localhost:7071 met SQLite (api/.dev/)
npm run dev          # in een tweede terminal: de app op http://localhost:5173
```

Lokaal kun je inloggen als elk e-mailadres (testinlog). `beheerder@school.nl` wordt
automatisch beheerder van de school.

Tests van de API: `npm test`.

## Installeren in Azure

### 1. Database

1. Maak in Azure een **SQL Database** (bijvoorbeeld *General Purpose – Serverless*,
   die pauzeert als niemand hem gebruikt).
2. Voer `database/schema.sql` uit, bijvoorbeeld in de Query editor van de database.
   Het script is veilig om nog eens te draaien.

### 2. Static Web App

1. Zet deze map in een GitHub-repository.
2. Maak in Azure een **Static Web App** en koppel die repository. Kies:
   - App location: `/`
   - Api location: `api`
   - Output location: `dist`

   Azure zet dan zelf een workflow (`.github/workflows/…`) met het deployment
   token in de repository. Haal die eerst binnen (`git pull`) voordat je verder
   werkt.

### 3. Instellingen (Static Web App → Environment variables)

| Naam | Waarde |
|---|---|
| `AZURE_SQL_CONNECTION_STRING` | connection string van de database (`Server=tcp:…;Database=…;User Id=…;Password=…;Encrypt=true;Connect Timeout=60`; een serverless database die pauzeert, heeft bij de eerste vraag even nodig) |
| `CODE_TOKEN_SECRET` | minstens 32 willekeurige tekens (voor de codes van ouders en het klasscherm) |
| `BOOTSTRAP_ADMIN_EMAILS` | e-mailadres van de eerste beheerder |
| `SCHOOL_NAAM` | naam van de school (alleen bij de allereerste inlog) |
| `AZURE_TENANT_ID` | id van de Microsoft-tenant van de school: alleen schoolaccounts komen binnen |

Zonder wachtwoord in de connection string kan ook: geef de Static Web App een
managed identity, maak die gebruiker aan in de database, en zet `AZURE_SQL_SERVER`
en `AZURE_SQL_DATABASE` in plaats van de connection string.

### 4. Inloggen met Microsoft

Op het gratis abonnement werkt "Inloggen met Microsoft" direct. Met
`AZURE_TENANT_ID` laat de API alleen accounts van de eigen school toe.

Wil je ook dat Microsoft zelf alleen schoolaccounts toont (Standard-abonnement):
maak een app-registratie met redirect-URI `https://<adres>/.auth/login/aad/callback`,
hernoem `staticwebapp.config.standard.json` naar `staticwebapp.config.json`, vul de
tenant-id in, en zet `AZURE_CLIENT_ID` en `AZURE_CLIENT_SECRET`.

### 5. Mail en Outlook-uitnodigingen (optioneel)

Maak een app-registratie met een client secret en de **Application**-rechten
`Mail.Send` (mail) en `Calendars.ReadWrite` (uitnodigingen), met admin consent. Zet:

| Naam | Waarde |
|---|---|
| `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` | van die app-registratie |
| `MAIL_FROM` | postvak waaruit wordt gemaild, bijvoorbeeld `planner@school.nl` |

Tip: beperk met een *application access policy* in Exchange de app tot dat ene postvak.
Een eigen mailserver kan ook: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.

### 6. Eerste keer

1. Log in met het adres uit `BOOTSTRAP_ADMIN_EMAILS`: je bent beheerder.
2. **Instellingen → School**: schooljaar, periodes, vakanties, vakken, toetslokaal, klasscherm, Zermelo.
3. **Instellingen → Rollen**: voeg coördinatoren, coaches en docenten toe op e-mailadres.
4. **Leerlingen**: leerlingen toevoegen (of importeren, zie hieronder). Een leerling met een
   e-mailadres wordt bij de eerste Microsoft-inlog vanzelf gekoppeld.

## Gegevens overnemen uit de oude app

1. Open de oude weekplanning, log in als beheerder en wacht tot alles is gesynchroniseerd.
2. Plak `scripts/exporteer-weekplanning.js` in de console van de browser. Er wordt
   `weekplanning-export.json` gedownload.
3. Draai het importscript tegen de nieuwe database:

   ```bash
   cd api && npm install && cd ..
   AZURE_SQL_CONNECTION_STRING="…" CODE_TOKEN_SECRET="…" \
     node scripts/import-sharepoint.mjs weekplanning-export.json --droog   # eerst alleen tellen
   AZURE_SQL_CONNECTION_STRING="…" CODE_TOKEN_SECRET="…" \
     node scripts/import-sharepoint.mjs weekplanning-export.json
   ```

   Voeg je IP-adres eerst toe aan de firewall van de SQL-server.

Wat wordt overgenomen: school, schooljaar, periodes, vakanties, leerlingen (met vakken
per periode en PWS), rollen, klassen en mentoren, de planning (standaardweek,
afwijkingen, opmerkingen en toetsen, uitgeschreven per schooldag), coachgesprekken,
verlof, ziekmeldingen, cijfers, huiswerk, aanwezigheid, vergaderingen, geïmporteerde
toetsen, toetslokaal, Zermelo-instellingen en de klasschermcode.

Niet overgenomen: wachtwoorden (iedereen logt in met Microsoft; ouders krijgen een
code), de beschikbaarheid per vak (docenten vullen nu hun eigen rooster in) en het
Zermelo-token (opnieuw koppelen in Instellingen).

Verwijder het exportbestand na de import: het bevat alle gegevens van de school.

## Mappen

```
src/                     frontend (React)
  lib/supabase.js        datalaag: zelfde vorm als supabase-js, praat met /api
api/src/
  app.js                 router van de API
  functions/index.js     Azure Functions (HTTP + Zermelo-timer)
  lib/schema.js          datamodel (bron voor database/schema.sql)
  lib/policies.js        wie mag wat, per tabel
  lib/data.js            generieke data-API, toetslokaal, wijzigingslog
  lib/rpc.js             serverfuncties (verlof, groepswijziging, …)
api/test/                tests (SQLite)
database/schema.sql      schema voor Azure SQL (npm run schema)
scripts/                 ontwikkelserver, schema, export en import
```
