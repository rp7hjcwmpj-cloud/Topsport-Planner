// Schrijft database/schema.sql (Azure SQL) uit api/src/lib/schema.js.
import { writeFileSync } from 'node:fs'
import { ddl } from '../api/src/lib/ddl.js'

const kop = `-- Weekplanning — schema voor Azure SQL
-- Gegenereerd uit api/src/lib/schema.js met: npm run schema
-- Veilig om opnieuw uit te voeren: bestaande tabellen en indexen worden overgeslagen,
-- ontbrekende kolommen in bestaande tabellen worden toegevoegd.

`
writeFileSync(new URL('../database/schema.sql', import.meta.url), kop + ddl('mssql').join('\nGO\n\n') + '\nGO\n')
console.log('database/schema.sql bijgewerkt')
